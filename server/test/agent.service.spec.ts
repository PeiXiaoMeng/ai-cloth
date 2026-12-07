import { ForbiddenException } from '@nestjs/common';
import { AgentService } from '../src/agent/agent.service';
import { SettingsService } from '../src/settings/settings.service';
import { DashscopeService } from '../src/tryon/dashscope.service';
import { SearchService } from '../src/search/search.service';
import { TryonService } from '../src/tryon/tryon.service';

const prisma = { clothingItem: { findUnique: jest.fn() } };
const settingsService = {
  getChatEnabled: jest.fn(),
  getChatDailyLimit: jest.fn(),
  getChatSystemPrompt: jest.fn(),
};
const dashscopeService = { chat: jest.fn() };
const searchService = { search: jest.fn() };
const tryonService = { leftCount: jest.fn() };

const redis = {
  get: jest.fn().mockResolvedValue(null),
  set: jest.fn().mockResolvedValue('OK'),
  incr: jest.fn().mockResolvedValue(1),
  expire: jest.fn().mockResolvedValue(1),
};

const service = new AgentService(
  prisma as never,
  settingsService as unknown as SettingsService,
  dashscopeService as unknown as DashscopeService,
  searchService as unknown as SearchService,
  tryonService as unknown as TryonService,
  redis as never,
);

function mockEnabled(dailyLimit = 20) {
  settingsService.getChatEnabled.mockResolvedValue(true);
  settingsService.getChatDailyLimit.mockResolvedValue(dailyLimit);
  settingsService.getChatSystemPrompt.mockResolvedValue('SYSTEM PROMPT');
}

beforeEach(() => {
  jest.clearAllMocks();
  redis.get.mockResolvedValue(null);
  redis.incr.mockResolvedValue(1);
});

describe('AgentService.chat (gates)', () => {
  it('rejects when the bot is disabled by the admin', async () => {
    settingsService.getChatEnabled.mockResolvedValue(false);
    await expect(service.chat(1, 'hello')).rejects.toThrow(ForbiddenException);
    expect(dashscopeService.chat).not.toHaveBeenCalled();
  });

  it('rejects once the daily limit is exceeded', async () => {
    mockEnabled(20);
    redis.incr.mockResolvedValue(21); // this message is #21 today
    await expect(service.chat(1, 'hello')).rejects.toThrow(ForbiddenException);
    expect(dashscopeService.chat).not.toHaveBeenCalled();
  });

  it('allows a message when used count equals the limit (the 20th message is free)', async () => {
    mockEnabled(20);
    dashscopeService.chat.mockResolvedValue({ content: 'ok', toolCalls: [], rawToolCalls: [] });
    await expect(service.chat(1, 'hello')).resolves.toEqual({ reply: 'ok', suggestedAction: null });
  });
});

describe('AgentService.chat (plain reply, no tools)', () => {
  it('returns the model content and persists both messages into Redis history', async () => {
    mockEnabled();
    dashscopeService.chat.mockResolvedValue({ content: '你好呀', toolCalls: [], rawToolCalls: [] });

    await expect(service.chat(1, '你好')).resolves.toEqual({ reply: '你好呀', suggestedAction: null });

    expect(dashscopeService.chat).toHaveBeenCalledTimes(1);
    const messages = dashscopeService.chat.mock.calls[0][0];
    expect(messages[0]).toMatchObject({ role: 'system', content: 'SYSTEM PROMPT' });
    expect(messages[messages.length - 1]).toMatchObject({ role: 'user', content: '你好' });

    // history written back with TTL
    expect(redis.set).toHaveBeenCalledWith(
      'chat:history:1',
      expect.stringContaining('你好'),
      'EX',
      1800,
    );
  });

  it('loads previous conversation from Redis into the context', async () => {
    mockEnabled();
    redis.get.mockResolvedValue(
      JSON.stringify([
        { role: 'user', content: '上次的问题' },
        { role: 'assistant', content: '上次的回答' },
      ]),
    );
    dashscopeService.chat.mockResolvedValue({ content: 'ok', toolCalls: [], rawToolCalls: [] });

    await service.chat(1, '继续');

    const messages = dashscopeService.chat.mock.calls[0][0];
    expect(messages).toHaveLength(4); // system + 2 history + new user
    expect(messages[1]).toMatchObject({ role: 'user', content: '上次的问题' });
  });
});

describe('AgentService.chat (tool-calling loop)', () => {
  it('executes searchItems then feeds the result back for the final answer', async () => {
    mockEnabled();
    dashscopeService.chat
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [{ id: 'call_1', name: 'searchItems', args: '{"query":"jean"}' }],
        rawToolCalls: [{ id: 'call_1', type: 'function', function: { name: 'searchItems', arguments: '{"query":"jean"}' } }],
      })
      .mockResolvedValueOnce({ content: '为你找到了牛仔裤', toolCalls: [], rawToolCalls: [] });

    searchService.search.mockResolvedValue({
      available: true,
      items: [{ id: 5, title: 'Blue Denim Jeans', category: 'Bottoms', isNew: true }],
      total: 1,
      took: 1,
    });

    const res = await service.chat(1, '有牛仔裤吗');

    expect(res).toEqual({ reply: '为你找到了牛仔裤', suggestedAction: { type: 'search', query: 'jean' } });
    expect(searchService.search).toHaveBeenCalledWith({ q: 'jean', limit: 5 });

    // the tool result was fed back to the model with the matching tool_call_id
    const secondCallMessages = dashscopeService.chat.mock.calls[1][0];
    expect(secondCallMessages[secondCallMessages.length - 1]).toMatchObject({
      role: 'tool',
      tool_call_id: 'call_1',
      content: expect.stringContaining('Blue Denim Jeans'),
    });
  });

  it('keeps only the latest searchItems keyword as suggestedAction', async () => {
    mockEnabled();
    dashscopeService.chat
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [{ id: 'c1', name: 'searchItems', args: '{"query":"shirt"}' }],
        rawToolCalls: [{ id: 'c1', type: 'function', function: { name: 'searchItems', arguments: '{"query":"shirt"}' } }],
      })
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [{ id: 'c2', name: 'searchItems', args: '{"query":"blue t-shirt"}' }],
        rawToolCalls: [{ id: 'c2', type: 'function', function: { name: 'searchItems', arguments: '{"query":"blue t-shirt"}' } }],
      })
      .mockResolvedValueOnce({ content: 'found it', toolCalls: [], rawToolCalls: [] });
    searchService.search.mockResolvedValue({ available: true, items: [], total: 0, took: 1 });

    await expect(service.chat(1, 'show me tops')).resolves.toMatchObject({ suggestedAction: { type: 'search', query: 'blue t-shirt' } });
  });

  it('maps a suggestNavigation tool call to a navigate suggestedAction', async () => {
    mockEnabled();
    dashscopeService.chat
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [{ id: 'c_nav', name: 'suggestNavigation', args: '{"page":"history"}' }],
        rawToolCalls: [{ id: 'c_nav', type: 'function', function: { name: 'suggestNavigation', arguments: '{"page":"history"}' } }],
      })
      .mockResolvedValueOnce({ content: 'Sure! Here is your try-on history.', toolCalls: [], rawToolCalls: [] });

    const res = await service.chat(1, 'my try-on history');

    expect(res).toEqual({
      reply: 'Sure! Here is your try-on history.',
      suggestedAction: { type: 'navigate', page: 'history' },
    });
  });

  it('ignores suggestNavigation pages outside the whitelist', async () => {
    mockEnabled();
    dashscopeService.chat
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [{ id: 'c_bad', name: 'suggestNavigation', args: '{"page":"admin"}' }],
        rawToolCalls: [{ id: 'c_bad', type: 'function', function: { name: 'suggestNavigation', arguments: '{"page":"admin"}' } }],
      })
      .mockResolvedValueOnce({ content: 'ok', toolCalls: [], rawToolCalls: [] });

    await expect(service.chat(1, 'open admin')).resolves.toEqual({
      reply: 'ok',
      suggestedAction: null,
    });
  });

  it('returns an error payload for an unknown tool instead of crashing', async () => {
    mockEnabled();
    dashscopeService.chat
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [{ id: 'call_1', name: 'deleteEverything', args: '{}' }],
        rawToolCalls: [{ id: 'call_1', type: 'function', function: { name: 'deleteEverything', arguments: '{}' } }],
      })
      .mockResolvedValueOnce({ content: '抱歉，做不到', toolCalls: [], rawToolCalls: [] });

    await expect(service.chat(1, '删库')).resolves.toEqual({ reply: '抱歉，做不到', suggestedAction: null });

    const secondCallMessages = dashscopeService.chat.mock.calls[1][0];
    expect(secondCallMessages[secondCallMessages.length - 1]).toMatchObject({
      role: 'tool',
      content: expect.stringContaining('Unknown tool'),
    });
  });

  it('gives a graceful fallback after too many tool rounds', async () => {
    mockEnabled();
    // the model keeps requesting tools forever -> loop must stop by itself
    dashscopeService.chat.mockImplementation(async () => ({
      content: null,
      toolCalls: [{ id: 'loop', name: 'searchItems', args: '{"query":"x"}' }],
      rawToolCalls: [{ id: 'loop', type: 'function', function: { name: 'searchItems', arguments: '{"query":"x"}' } }],
    }));
    searchService.search.mockResolvedValue({ available: true, items: [], total: 0, took: 1 });

    await expect(service.chat(1, 'fallback test')).resolves.toMatchObject({
      reply: expect.stringContaining('mall pages'),
      suggestedAction: { type: 'search', query: 'x' },
    });
    expect(dashscopeService.chat).toHaveBeenCalledTimes(5); // MAX_TOOL_ROUNDS
  });

  it('executes getQuota through the try-on service', async () => {
    mockEnabled();
    dashscopeService.chat
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [{ id: 'call_q', name: 'getQuota', args: '{}' }],
        rawToolCalls: [{ id: 'call_q', type: 'function', function: { name: 'getQuota', arguments: '{}' } }],
      })
      .mockResolvedValueOnce({ content: '你还剩2次', toolCalls: [], rawToolCalls: [] });
    tryonService.leftCount.mockResolvedValue({ tryOnLimit: 3, tryOnUsed: 1, quotaBonus: 0, tryOnLeft: 2 });

    await expect(service.chat(1, '我还剩几次')).resolves.toEqual({ reply: '你还剩2次', suggestedAction: null });
    expect(tryonService.leftCount).toHaveBeenCalledWith(1);
  });
});
