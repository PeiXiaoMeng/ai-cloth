import { SettingsService } from '../src/settings/settings.service';

const prisma = { setting: { upsert: jest.fn() } };
const service = new SettingsService(prisma as never);

beforeEach(() => {
  jest.clearAllMocks();
});

describe('SettingsService.getTryOnLimit', () => {
  it('parses the stored setting value', async () => {
    prisma.setting.upsert.mockResolvedValue({ key: 'TRY_ON_LIMIT', value: '5' });
    await expect(service.getTryOnLimit()).resolves.toBe(5);
    expect(prisma.setting.upsert).toHaveBeenCalledWith({
      where: { key: 'TRY_ON_LIMIT' },
      update: {},
      create: { key: 'TRY_ON_LIMIT', value: '3' },
    });
  });

  it('seeds the default of 3 when the setting does not exist yet', async () => {
    prisma.setting.upsert.mockResolvedValue({ key: 'TRY_ON_LIMIT', value: '3' });
    await expect(service.getTryOnLimit()).resolves.toBe(3);
    // the upsert create branch carries the default
    expect(prisma.setting.upsert.mock.calls[0][0].create.value).toBe('3');
  });
});

describe('SettingsService.setTryOnLimit (input validation)', () => {
  it('persists a valid non-negative integer', async () => {
    await expect(service.setTryOnLimit(10)).resolves.toBe(10);
    expect(prisma.setting.upsert).toHaveBeenCalledWith({
      where: { key: 'TRY_ON_LIMIT' },
      update: { value: '10' },
      create: { key: 'TRY_ON_LIMIT', value: '10' },
    });
  });

  it('accepts 0 (admin can freeze try-ons)', async () => {
    await expect(service.setTryOnLimit(0)).resolves.toBe(0);
  });

  it('rejects negative values', async () => {
    await expect(service.setTryOnLimit(-1)).rejects.toThrow();
    expect(prisma.setting.upsert).not.toHaveBeenCalled();
  });

  it('rejects non-integers', async () => {
    await expect(service.setTryOnLimit(2.5)).rejects.toThrow();
    expect(prisma.setting.upsert).not.toHaveBeenCalled();
  });
});
