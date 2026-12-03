import { TryonProcessor } from '../src/tryon/tryon.processor';

// Replace BullMQ entirely: no real Redis connection, the Worker stub just absorbs
// the constructor. We invoke the state machine via processor.process(job) directly.
jest.mock('bullmq', () => ({
  Worker: class {
    constructor(_name: string, _processor: unknown, _opts: unknown) {}
  },
  Queue: class {
    constructor(_name: string, _opts: unknown) {}
  },
}));

// Network layer of downloadToPublic: mocked so no real HTTP happens
jest.mock('axios', () => ({ __esModule: true, default: { get: jest.fn() } }));
const axios = require('axios').default as { get: jest.Mock };

const prisma = {
  tryOnRecord: {
    findUnique: jest.fn(),
    update: jest.fn(),
  },
  clothingItem: { findUnique: jest.fn() },
};
const dashscopeService = { tryOn: jest.fn() };

const processor = new TryonProcessor(prisma as never, dashscopeService as never);

// Build a minimal fake BullMQ job
function fakeJob(overrides: {
  recordId?: number;
  attemptsMade?: number;
  attempts?: number;
} = {}) {
  return {
    data: {
      recordId: overrides.recordId ?? 77,
      itemId: 10,
      personImageUrl: 'http://x/person.jpg',
      baseUrl: 'http://localhost:3000',
    },
    attemptsMade: overrides.attemptsMade ?? 0,
    opts: { attempts: overrides.attempts ?? 2 },
  } as never;
}

const PENDING_RECORD = { id: 77, status: 'PENDING' };
const ITEM = { id: 10, image: '/static/uploads/items/tee.jpg' };

beforeEach(() => {
  jest.clearAllMocks();
  prisma.tryOnRecord.update.mockResolvedValue({});
});

afterAll(() => {
  // remove the tiny download artifacts created by the success-path test
  const fs = require('fs') as typeof import('fs');
  const path = require('path') as typeof import('path');
  fs.rmSync(path.join(process.cwd(), 'public', 'uploads', 'tryon'), { recursive: true, force: true });
});

describe('TryonProcessor.process (PENDING -> PROCESSING -> SUCCESS | FAILED)', () => {
  it('drives PENDING through PROCESSING to SUCCESS and stores the local result image', async () => {
    prisma.tryOnRecord.findUnique.mockResolvedValue(PENDING_RECORD);
    prisma.clothingItem.findUnique.mockResolvedValue(ITEM);
    dashscopeService.tryOn.mockResolvedValue('https://dashscope.example/result.png');
    axios.get.mockResolvedValue({ data: Buffer.from('fake-image-bytes') });

    await processor.process(fakeJob());

    // First transition: PENDING -> PROCESSING
    expect(prisma.tryOnRecord.update).toHaveBeenCalledWith({
      where: { id: 77 },
      data: { status: 'PROCESSING' },
    });
    // Final transition: SUCCESS with the locally downloaded image and cleared error
    expect(prisma.tryOnRecord.update).toHaveBeenLastCalledWith({
      where: { id: 77 },
      data: expect.objectContaining({
        status: 'SUCCESS',
        errorMsg: null,
        resultImg: expect.stringMatching(/^\/static\/uploads\/tryon\/result_/),
      }),
    });
    // The AI service got the garment URL rebuilt from baseUrl (item.image is relative)
    expect(dashscopeService.tryOn).toHaveBeenCalledWith(
      'http://x/person.jpg',
      'http://localhost:3000/static/uploads/items/tee.jpg',
    );
  });

  it('returns silently when the record was deleted while queued', async () => {
    prisma.tryOnRecord.findUnique.mockResolvedValue(null);

    await expect(processor.process(fakeJob())).resolves.toBeUndefined();

    expect(prisma.tryOnRecord.update).not.toHaveBeenCalled();
    expect(dashscopeService.tryOn).not.toHaveBeenCalled();
  });

  it('ignores duplicate delivery when the record is already SUCCESS', async () => {
    prisma.tryOnRecord.findUnique.mockResolvedValue({ id: 77, status: 'SUCCESS' });

    await expect(processor.process(fakeJob())).resolves.toBeUndefined();

    expect(prisma.tryOnRecord.update).not.toHaveBeenCalled();
    expect(dashscopeService.tryOn).not.toHaveBeenCalled();
  });

  it('marks the record FAILED when the item no longer exists', async () => {
    prisma.tryOnRecord.findUnique.mockResolvedValue(PENDING_RECORD);
    prisma.clothingItem.findUnique.mockResolvedValue(null);

    await processor.process(fakeJob());

    expect(prisma.tryOnRecord.update).toHaveBeenCalledWith({
      where: { id: 77 },
      data: { status: 'FAILED', errorMsg: 'Item no longer exists' },
    });
    expect(dashscopeService.tryOn).not.toHaveBeenCalled();
  });
});

describe('TryonProcessor.process (DashScope failure & retry semantics)', () => {
  const BOOM = new Error('DashScope timeout');

  function mockFailingRun() {
    prisma.tryOnRecord.findUnique.mockResolvedValue(PENDING_RECORD);
    prisma.clothingItem.findUnique.mockResolvedValue(ITEM);
    dashscopeService.tryOn.mockRejectedValue(BOOM);
  }

  it('keeps PROCESSING and rethrows on a non-final attempt (BullMQ will retry)', async () => {
    mockFailingRun();

    await expect(processor.process(fakeJob({ attemptsMade: 0, attempts: 2 }))).rejects.toThrow(
      'DashScope timeout',
    );

    // Only the PROCESSING transition happened — no FAILED write, the record
    // stays recoverable for the retried attempt
    expect(prisma.tryOnRecord.update).toHaveBeenCalledTimes(1);
    expect(prisma.tryOnRecord.update).toHaveBeenCalledWith({
      where: { id: 77 },
      data: { status: 'PROCESSING' },
    });
  });

  it('marks FAILED with the error message on the final attempt and still rethrows', async () => {
    mockFailingRun();

    await expect(processor.process(fakeJob({ attemptsMade: 1, attempts: 2 }))).rejects.toThrow(
      'DashScope timeout',
    );

    expect(prisma.tryOnRecord.update).toHaveBeenCalledWith({
      where: { id: 77 },
      data: { status: 'FAILED', errorMsg: 'DashScope timeout' },
    });
  });

  it('truncates oversized error messages to 500 characters', async () => {
    mockFailingRun();
    const longError = new Error('x'.repeat(600));
    dashscopeService.tryOn.mockRejectedValue(longError);

    await expect(
      processor.process(fakeJob({ attemptsMade: 1, attempts: 2 })),
    ).rejects.toThrow();

    const failedCall = prisma.tryOnRecord.update.mock.calls.find(
      (c) => (c[0] as { data: { status: string } }).data.status === 'FAILED',
    );
    expect((failedCall?.[0] as { data: { errorMsg: string } }).data.errorMsg).toHaveLength(500);
  });

  it('falls back to the remote URL when the result image download fails', async () => {
    prisma.tryOnRecord.findUnique.mockResolvedValue(PENDING_RECORD);
    prisma.clothingItem.findUnique.mockResolvedValue(ITEM);
    dashscopeService.tryOn.mockResolvedValue('https://dashscope.example/result.png');
    axios.get.mockRejectedValue(new Error('download failed'));

    await processor.process(fakeJob());

    // Download failure must not fail the whole run: SUCCESS with the remote URL kept
    expect(prisma.tryOnRecord.update).toHaveBeenLastCalledWith({
      where: { id: 77 },
      data: { status: 'SUCCESS', resultImg: 'https://dashscope.example/result.png', errorMsg: null },
    });
  });
});
