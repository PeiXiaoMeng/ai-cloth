import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import sharp from 'sharp';
import { existsSync, mkdirSync } from 'fs';
import { join, resolve, sep } from 'path';

type Gender = 'male' | 'female';

interface Slot {
  left: number;
  top: number;
  width: number;
  height: number;
}

const SLOTS: Record<Gender, { top: Slot; bottom: Slot }> = {
  male: {
    top: { left: 180, top: 175, width: 410, height: 370 },
    bottom: { left: 225, top: 500, width: 330, height: 545 },
  },
  female: {
    top: { left: 205, top: 185, width: 360, height: 340 },
    bottom: { left: 240, top: 500, width: 290, height: 540 },
  },
};

@Injectable()
export class OutfitService {
  constructor(private readonly prisma: PrismaService) {}

  async compose(topId: number, bottomId: number, genderInput: string): Promise<{ url: string }> {
    const gender: Gender = genderInput === 'female' ? 'female' : genderInput === 'male' ? 'male' : (() => {
      throw new BadRequestException('gender must be male or female');
    })();

    if (!Number.isFinite(topId) || !Number.isFinite(bottomId)) {
      throw new BadRequestException('topId and bottomId are required');
    }

    const [top, bottom] = await Promise.all([
      this.prisma.clothingItem.findUnique({ where: { id: topId } }),
      this.prisma.clothingItem.findUnique({ where: { id: bottomId } }),
    ]);
    if (!top || !bottom) throw new NotFoundException('Top or bottom item not found');

    const outDir = join(process.cwd(), 'public', 'outfits');
    if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true });

    const filename = `${gender}-${topId}-${bottomId}.png`;
    const outPath = join(outDir, filename);
    if (!existsSync(outPath)) {
      const basePath = join(process.cwd(), 'public', 'mannequins', `${gender}.png`);
      if (!existsSync(basePath)) throw new NotFoundException(`Mannequin base not found: ${gender}`);

      const [topPng, bottomPng] = await Promise.all([
        this.removeWhiteBackground(this.resolveStatic(top.image)),
        this.removeWhiteBackground(this.resolveStatic(bottom.image)),
      ]);

      const slots = SLOTS[gender];
      const [topLayer, bottomLayer] = await Promise.all([
        this.fitIntoSlot(topPng, slots.top),
        this.fitIntoSlot(bottomPng, slots.bottom),
      ]);

      await sharp(basePath)
        .composite([
          { input: bottomLayer, left: slots.bottom.left, top: slots.bottom.top },
          { input: topLayer, left: slots.top.left, top: slots.top.top },
        ])
        .png()
        .toFile(outPath);
    }

    return { url: `/static/outfits/${filename}` };
  }

  private resolveStatic(image: string): string {
    if (!image) throw new BadRequestException('Item has no image');
    let url = image;
    if (/^https?:\/\//.test(url)) {
      const matched = url.match(/^https?:\/\/[^/]+(\/static\/.*)$/);
      if (!matched) throw new BadRequestException('Remote item images are not supported');
      url = matched[1];
    }
    const relative = url.replace(/^\/static\//, '');
    const publicRoot = resolve(process.cwd(), 'public');
    const fullPath = resolve(publicRoot, relative);
    if (fullPath !== publicRoot && !fullPath.startsWith(publicRoot + sep)) {
      throw new BadRequestException('Invalid image path');
    }
    if (!existsSync(fullPath)) throw new NotFoundException(`Item image not found: ${relative}`);
    return fullPath;
  }

  private async removeWhiteBackground(inputPath: string): Promise<Buffer> {
    const { data, info } = await sharp(inputPath)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const { width, height, channels } = info;
    const pixelCount = width * height;
    const visited = new Uint8Array(pixelCount);
    const transparent = new Uint8Array(pixelCount);
    const stack: number[] = [];

    const nearWhite = (idx: number) => {
      const p = idx * channels;
      return data[p] > 232 && data[p + 1] > 232 && data[p + 2] > 232;
    };

    const push = (idx: number) => {
      if (idx < 0 || idx >= pixelCount || visited[idx]) return;
      if (!nearWhite(idx)) return;
      stack.push(idx);
    };

    for (let x = 0; x < width; x += 1) {
      push(x);
      push((height - 1) * width + x);
    }
    for (let y = 0; y < height; y += 1) {
      push(y * width);
      push(y * width + width - 1);
    }

    while (stack.length > 0) {
      const idx = stack.pop() as number;
      if (visited[idx]) continue;
      visited[idx] = 1;
      transparent[idx] = 1;
      const x = idx % width;
      if (x > 0) push(idx - 1);
      if (x < width - 1) push(idx + 1);
      if (idx >= width) push(idx - width);
      if (idx < pixelCount - width) push(idx + width);
    }

    const rgba = Buffer.alloc(pixelCount * 4);
    for (let i = 0; i < pixelCount; i += 1) {
      const src = i * channels;
      const dst = i * 4;
      rgba[dst] = data[src];
      rgba[dst + 1] = data[src + 1];
      rgba[dst + 2] = data[src + 2];
      rgba[dst + 3] = transparent[i] ? 0 : 255;
    }

    return sharp(rgba, { raw: { width, height, channels: 4 } })
      .trim()
      .png()
      .toBuffer();
  }

  private async fitIntoSlot(input: Buffer, slot: Slot): Promise<Buffer> {
    const metadata = await sharp(input).metadata();
    const srcWidth = metadata.width || slot.width;
    const srcHeight = metadata.height || slot.height;
    return sharp(input).resize(slot.width, slot.height, { fit: 'fill' }).png().toBuffer();
  }
}
