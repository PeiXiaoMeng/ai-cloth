import { BadRequestException, Body, Controller, Post, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AgentService } from './agent.service';

/**
 * AI customer-service bot endpoints for the mini-program.
 * Requires auth: every conversation belongs to a logged-in user.
 */
@Controller('agent')
export class AgentController {
  constructor(private readonly agentService: AgentService) {}

  /** POST /agent/chat { message } -> { reply, suggestedAction } (non-streaming MVP; SSE later) */
  @Post('chat')
  @UseGuards(JwtAuthGuard)
  async chat(@Req() req: Request & { userId: number }, @Body() body: { message?: string }) {
    const message = (body.message ?? '').trim();
    if (!message) {
      throw new BadRequestException('message is required');
    }
    if (message.length > 500) {
      throw new BadRequestException('message is too long (max 500 characters)');
    }
    return this.agentService.chat(req.userId, message);
  }
}
