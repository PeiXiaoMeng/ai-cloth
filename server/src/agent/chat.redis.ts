import { Injectable, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { redisConnection } from '../tryon/tryon.queue';

/**
 * Dedicated Redis connection for the chat bot (separate from the BullMQ connections):
 * holds conversation history and daily-rate-limit counters. Both are ephemeral
 * (TTL-bounded), so the chat feature adds no durable state to Redis.
 */
@Injectable()
export class ChatRedis extends Redis implements OnModuleDestroy {
  constructor() {
    super(redisConnection().url, { maxRetriesPerRequest: null });
  }

  async onModuleDestroy() {
    await this.quit().catch(() => undefined); // graceful shutdown, never block the app
  }
}
