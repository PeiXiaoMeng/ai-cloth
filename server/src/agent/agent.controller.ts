import { BadRequestException, Body, Controller, Post, Req, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { DashscopeService } from '../tryon/dashscope.service';
import { AgentService } from './agent.service';

/**
 * AI customer-service bot endpoints for the mini-program.
 * Requires auth: every conversation belongs to a logged-in user.
 */
@Controller('agent')
export class AgentController {
  constructor(
    private readonly agentService: AgentService,
    private readonly dashscopeService: DashscopeService,
  ) {}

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

  /**
   * POST /agent/voice { file } -> { text }
   * Upload a short voice clip, transcribe it server-side, and let the client
   * fill the chat input with the result (user confirms before sending).
   */
  @Post('voice')
  @UseGuards(JwtAuthGuard)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  async voice(@Req() req: Request & { userId: number }, @UploadedFile() file?: Express.Multer.File) {
    if (!file) {
      throw new BadRequestException('Audio file is required (multipart field: file)');
    }
    const text = await this.dashscopeService.transcribe(file.buffer, file.originalname, file.mimetype);
    return { text };
  }
}
