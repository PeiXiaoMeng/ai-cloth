import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { TryonService } from '../src/tryon/tryon.service';
import { SettingsService } from '../src/settings/settings.service';
import { TryonQueue } from '../src/tryon/tryon.queue';

// --- Hand-rolled mocks (no @nestjs/testing needed for unit tests) ---

const prisma = {
  clothingItem: { findUnique: jest.fn() },
  user: { findUnique: jest.fn() },
  tryOnRecord: {
    count: jest.fn(),
    create: jest.fn(),
  },
};

const settingsService = { getTryOnLimit: jest.fn() };
const tryonQueue = { enqueue: jest.fn() };

const service = new TryonService(
  prisma as never,
  settingsService as unknown as SettingsService,
  tryonQueue as unknown as TryonQueue,
);

// Default: a world where the user has quota left
function mockAvailableQuota(limit = 3, bonus = 0, used = 0) {
  settingsService.getTryOnLimit.mockResolvedValue(limit);
  prisma.user.findUnique.mockResolvedValue({ id: 1, quotaBonus: bonus });
  prisma.tryOnRecord.count.mockResolvedValue(used);
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('TryonService.leftCount (quota arithmetic)', () => {
  it('returns the base limit when nothing is used and no bonus', async () => {
    mockAvailableQuota(3, 0, 0);
    await expect(service.leftCount(1)).resolves.toMatchObject({
      tryOnLimit: 3,
      tryOnUsed: 0,
      quotaBonus: 0,
      tryOnLeft: 3,
    });
  });

  it('adds the admin quotaBonus to the remaining count', async () => {
    mockAvailableQuota(3, 2, 2);
    await expect(service.leftCount(1)).resolves.toMatchObject({ tryOnLeft: 3 });
  });

  it('floors the remaining count at 0 when usage exceeds limit + bonus', async () => {
    mockAvailableQuota(3, 1, 5); // 3 + 1 - 5 = -1 -> must not go negative
    await expect(service.leftCount(1)).resolves.toMatchObject({ tryOnLeft: 0 });
  });

  it('treats a missing user as zero bonus instead of crashing', async () => {
    settingsService.getTryOnLimit.mockResolvedValue(3);
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.tryOnRecord.count.mockResolvedValue(1);
    await expect(service.leftCount(999)).resolves.toMatchObject({
      quotaBonus: 0,
      tryOnLeft: 2,
    });
  });

  it('counts only SUCCESS records as used (failed ones are free)', async () => {
    mockAvailableQuota(3, 0, 0);
    await service.leftCount(1);
    expect(prisma.tryOnRecord.count).toHaveBeenCalledWith({
      where: { userId: 1, status: 'SUCCESS' },
    });
  });
});

describe('TryonService.tryOn (quota gate)', () => {
  const input = { userId: 1, itemId: 10, personImageUrl: 'http://x/p.jpg', baseUrl: 'http://localhost:3000' };

  it('rejects with ForbiddenException when the quota is exhausted', async () => {
    prisma.clothingItem.findUnique.mockResolvedValue({ id: 10 });
    mockAvailableQuota(3, 0, 3); // 3 + 0 - 3 = 0 left
    await expect(service.tryOn(input)).rejects.toThrow(ForbiddenException);
    expect(prisma.tryOnRecord.create).not.toHaveBeenCalled();
    expect(tryonQueue.enqueue).not.toHaveBeenCalled();
  });

  it('still rejects when usage exceeds limit + bonus (negative balance)', async () => {
    prisma.clothingItem.findUnique.mockResolvedValue({ id: 10 });
    mockAvailableQuota(3, 1, 5); // -1 left
    await expect(service.tryOn(input)).rejects.toThrow(ForbiddenException);
  });

  it('rejects with NotFoundException when the item does not exist (before quota math)', async () => {
    prisma.clothingItem.findUnique.mockResolvedValue(null);
    await expect(service.tryOn(input)).rejects.toThrow(NotFoundException);
  });

  it('rejects with BadRequestException when a task is already in flight', async () => {
    prisma.clothingItem.findUnique.mockResolvedValue({ id: 10 });
    mockAvailableQuota(3, 0, 0);
    prisma.tryOnRecord.count
      .mockResolvedValueOnce(0) // SUCCESS count for leftCount
      .mockResolvedValueOnce(1); // in-flight PENDING/PROCESSING count
    await expect(service.tryOn(input)).rejects.toThrow(BadRequestException);
    expect(prisma.tryOnRecord.create).not.toHaveBeenCalled();
  });

  it('creates a PENDING record and enqueues the job when quota is available', async () => {
    prisma.clothingItem.findUnique.mockResolvedValue({ id: 10 });
    mockAvailableQuota(3, 0, 0);
    prisma.tryOnRecord.count
      .mockResolvedValueOnce(0) // SUCCESS count
      .mockResolvedValueOnce(0); // no in-flight task
    prisma.tryOnRecord.create.mockResolvedValue({ id: 77, status: 'PENDING' });

    const record = await service.tryOn(input);

    expect(record).toMatchObject({ id: 77, status: 'PENDING' });
    expect(prisma.tryOnRecord.create).toHaveBeenCalledWith({
      data: { userId: 1, itemId: 10, status: 'PENDING', inputImg: 'http://x/p.jpg' },
    });
    expect(tryonQueue.enqueue).toHaveBeenCalledWith({
      recordId: 77,
      itemId: 10,
      personImageUrl: 'http://x/p.jpg',
      baseUrl: 'http://localhost:3000',
    });
  });

  it('allows a new task when previous ones are all finished (no in-flight record)', async () => {
    prisma.clothingItem.findUnique.mockResolvedValue({ id: 10 });
    mockAvailableQuota(3, 0, 3); // quota exhausted? no: 3 - 3 = 0... use 2 used instead
    prisma.tryOnRecord.count
      .mockResolvedValueOnce(2) // SUCCESS count -> 1 left
      .mockResolvedValueOnce(0); // no in-flight
    prisma.tryOnRecord.create.mockResolvedValue({ id: 78, status: 'PENDING' });

    await expect(service.tryOn(input)).resolves.toMatchObject({ status: 'PENDING' });
  });
});
