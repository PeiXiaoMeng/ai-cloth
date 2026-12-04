import { ForbiddenException, Inject, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { DashscopeService } from '../tryon/dashscope.service';
import { SearchService } from '../search/search.service';
import { TryonService } from '../tryon/tryon.service';
import { ChatRedis } from './chat.redis';

type ChatRole = 'system' | 'user' | 'assistant' | 'tool';
interface ChatMessage {
  role: ChatRole;
  content: string | null;
  tool_calls?: unknown[];
  tool_call_id?: string;
}

interface ToolCall {
  id: string;
  name: string;
  args: string;
}

const HISTORY_KEY = (userId: number) => `chat:history:${userId}`;
const DAILY_KEY = (userId: number) => `chat:daily:${userId}:${new Date().toISOString().slice(0, 10)}`;
const HISTORY_TTL_SECONDS = 30 * 60; // conversation memory lives half an hour after the last message
const MAX_HISTORY_MESSAGES = 20; // 10 rounds of user+assistant, keeps the context (and cost) bounded
const MAX_TOOL_ROUNDS = 5; // hard stop so the model cannot loop tool calls forever

/** Read-only tools exposed to the model. Write operations must NEVER be added here. */
const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'searchItems',
      description:
                'Search the on-sale clothing items in the mall by keyword. Call this whenever the user is looking for a style or category, or asks for recommendations.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Search keyword, e.g. "white shirt", "jeans"' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getItemDetail',
      description: 'Look up the details of one item (title, category).',
      parameters: {
        type: 'object',
        properties: {
          itemId: { type: 'integer', description: 'Item ID' },
        },
        required: ['itemId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getQuota',
      description:
                "Check the current user's remaining AI try-on count. Call when the user asks about quota or how many try-ons are left.",
      parameters: { type: 'object', properties: {} },
    },
  },
];

@Injectable()
export class AgentService {
  private readonly logger = new Logger(AgentService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settingsService: SettingsService,
    private readonly dashscopeService: DashscopeService,
    private readonly searchService: SearchService,
    private readonly tryonService: TryonService,
    @Inject(ChatRedis) private readonly redis: ChatRedis,
  ) {}

  /**
   * One user turn: rate-limit, load memory, run the tool-calling loop,
   * then persist the exchange back into the Redis conversation history.
   */
  async chat(userId: number, message: string): Promise<{ reply: string }> {
    if (!(await this.settingsService.getChatEnabled())) {
      throw new ForbiddenException('AI assistant is under maintenance, please try again later');
    }

    const dailyLimit = await this.settingsService.getChatDailyLimit();
    const used = await this.redis.incr(DAILY_KEY(userId));
    if (used === 1) {
      await this.redis.expire(DAILY_KEY(userId), 60 * 60 * 24);
    }
    if (dailyLimit > 0 && used > dailyLimit) {
      throw new ForbiddenException(
        `Daily chat limit (${dailyLimit}) reached, please try again tomorrow`,
      );
    }

    const [systemPrompt, history] = await Promise.all([
      this.settingsService.getChatSystemPrompt(),
      this.getHistory(userId),
    ]);

    const messages: ChatMessage[] = [
      { role: 'system', content: systemPrompt },
      ...history,
      { role: 'user', content: message },
    ];

    const reply = await this.runAgentLoop(userId, messages);

    await this.appendHistory(userId, [
      { role: 'user', content: message },
      { role: 'assistant', content: reply },
    ]);

    return { reply };
  }

  /** function-calling loop: let the model call tools until it produces a final text answer */
  private async runAgentLoop(userId: number, messages: ChatMessage[]): Promise<string> {
    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const { content, toolCalls, rawToolCalls } = await this.dashscopeService.chat(
        messages,
        TOOLS as never,
      );

      if (toolCalls.length === 0) {
        return content ?? 'Sorry, I did not quite get that. Could you rephrase it?';
      }

      messages.push({ role: 'assistant', content: content ?? '', tool_calls: rawToolCalls });
      for (const call of toolCalls) {
        const result = await this.executeTool(userId, call.name, call.args);
        this.logger.log(`[chat] tool ${call.name}(${call.args}) -> ${JSON.stringify(result).slice(0, 300)}`);
        messages.push({
          role: 'tool',
          tool_call_id: call.id,
          content: JSON.stringify(result),
        });
      }
    }

    // Safety net after MAX_TOOL_ROUNDS: stop the loop with a graceful fallback
    return 'This one is a bit tricky for me - please keep browsing the mall pages for related items.';
  }

  /** Execute one whitelisted, read-only tool. Everything is wrapped: a tool failure becomes an error payload for the model, never a thrown exception. */
  private async executeTool(userId: number, name: string, argsJson: string): Promise<unknown> {
    let args: Record<string, unknown> = {};
    try {
      args = JSON.parse(argsJson || '{}');
    } catch {
      return { error: 'Invalid tool arguments' };
    }

    try {
      switch (name) {
        case 'searchItems': {
          const res = await this.searchService.search({
            q: String(args.query ?? ''),
            limit: 5,
          });
          return {
            available: res.available,
            items: res.items.map((i) => ({
              id: i.id,
              title: i.title,
              category: i.category,
              isNew: i.isNew,
            })),
          };
        }
        case 'getItemDetail': {
          const item = await this.prisma.clothingItem.findUnique({
            where: { id: Number(args.itemId) },
          });
          return item
            ? { id: item.id, title: item.title, category: item.category }
            : { error: 'Item not found' };
        }
        case 'getQuota': {
          return await this.tryonService.leftCount(userId);
        }
        default:
          return { error: `Unknown tool: ${name}` };
      }
    } catch (e) {
      return { error: (e as Error).message };
    }
  }

  // ---------- conversation memory (Redis, TTL-bounded) ----------

  private async getHistory(userId: number): Promise<ChatMessage[]> {
    const raw = await this.redis.get(HISTORY_KEY(userId));
    if (!raw) return [];
    try {
      return JSON.parse(raw) as ChatMessage[];
    } catch {
      return []; // corrupt payload is not worth failing a chat over
    }
  }

  private async appendHistory(userId: number, entries: ChatMessage[]) {
    const history = await this.getHistory(userId);
    history.push(...entries);
    const trimmed = history.slice(-MAX_HISTORY_MESSAGES);
    await this.redis.set(HISTORY_KEY(userId), JSON.stringify(trimmed), 'EX', HISTORY_TTL_SECONDS);
  }
}
