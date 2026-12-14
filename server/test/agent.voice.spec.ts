import { BadRequestException } from '@nestjs/common';
import { AgentController } from '../src/agent/agent.controller';
import { AgentService } from '../src/agent/agent.service';
import { DashscopeService } from '../src/tryon/dashscope.service';

describe('AgentController.voice', () => {
  const file = {
    buffer: Buffer.from('fake-audio'),
    originalname: 'voice.mp3',
    mimetype: 'audio/mpeg',
  } as Express.Multer.File;

  it('transcribes the uploaded audio and returns the text', async () => {
    const transcribe = jest.fn().mockResolvedValue('find me a blue t-shirt');
    const controller = new AgentController(
      {} as unknown as AgentService,
      { transcribe } as unknown as DashscopeService,
    );

    await expect(controller.voice({} as never, file)).resolves.toEqual({
      text: 'find me a blue t-shirt',
    });
    expect(transcribe).toHaveBeenCalledWith(file.buffer, 'voice.mp3', 'audio/mpeg');
  });

  it('rejects a request without an audio file', async () => {
    const controller = new AgentController(
      {} as unknown as AgentService,
      { transcribe: jest.fn() } as unknown as DashscopeService,
    );

    await expect(controller.voice({} as never, undefined)).rejects.toThrow(BadRequestException);
  });
});

describe('DashscopeService.transcribe (mock mode)', () => {
  const originalMock = process.env.DASHSCOPE_MOCK;

  afterEach(() => {
    process.env.DASHSCOPE_MOCK = originalMock;
  });

  it('returns a canned transcription without calling the network', async () => {
    process.env.DASHSCOPE_MOCK = 'true';
    const service = new DashscopeService();

    await expect(
      service.transcribe(Buffer.from('fake-audio'), 'voice.mp3', 'audio/mpeg'),
    ).resolves.toContain('[MOCK]');
  });
});
