// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { EditApplicator } from './edit-applicator';
import { ImageEdits } from '../interfaces';
import { ImageFitTypes } from '../enums';
import { ImageProcessingError } from '../types';
import { SharpUtils } from '../utils/sharp-utils';
import { SmartCropService } from '../../smart-crop/smart-crop.service';
import { ContentModerationService } from '../../content-moderation/content-moderation.service';
import { CacheRegistry } from '../../cache/cache-registry';
import { ORIGIN_BODY_LIMIT_BYTES } from '../../../utils/origin-body-limit';
import sharp from 'sharp';

jest.mock('../utils/sharp-utils');
jest.mock('../../smart-crop/smart-crop.service');
jest.mock('../../content-moderation/content-moderation.service');

const createMockSharp = (metadata = { width: 800, height: 600, format: 'jpeg', pages: 1 }) => {
  const mock: any = {
    metadata: jest.fn().mockResolvedValue(metadata),
    resize: jest.fn().mockReturnThis(),
    rotate: jest.fn().mockReturnThis(),
    sharpen: jest.fn().mockReturnThis(),
    toFormat: jest.fn().mockReturnThis(),
    flip: jest.fn().mockReturnThis(),
    flop: jest.fn().mockReturnThis(),
    grayscale: jest.fn().mockReturnThis(),
    extract: jest.fn().mockReturnThis(),
  };
  return mock;
};

const mockOriginFetcher = { fetchImage: jest.fn() };
const mockExecute = jest.fn().mockResolvedValue({ fallbackApplied: false });
const mockContentModerationExecute = jest.fn().mockResolvedValue(undefined);

describe('EditApplicator', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (SharpUtils.shouldSkipForAnimation as jest.Mock).mockReturnValue(false);
    (SharpUtils.isAllowedTransformation as jest.Mock).mockReturnValue(true);
    (SmartCropService.getInstance as jest.Mock).mockReturnValue({ execute: mockExecute });
    (ContentModerationService.getInstance as jest.Mock).mockReturnValue({ execute: mockContentModerationExecute });
  });

  describe('applyEdits', () => {
    it('Should apply basic edits via default case', async () => {
      const mockImage = createMockSharp();
      const edits: ImageEdits = { flip: true };

      await EditApplicator.applyEdits(mockImage, edits, mockOriginFetcher as any);

      expect(mockImage.flip).toHaveBeenCalledWith(true);
    });

    it('Should handle rotate with numeric value', async () => {
      const mockImage = createMockSharp();
      const edits: ImageEdits = { rotate: 90 };

      await EditApplicator.applyEdits(mockImage, edits, mockOriginFetcher as any);

      expect(mockImage.rotate).toHaveBeenCalledWith(90);
    });

    it('Should handle rotate with null string value', async () => {
      const mockImage = createMockSharp();
      const edits: ImageEdits = { rotate: 'null' };

      await EditApplicator.applyEdits(mockImage, edits, mockOriginFetcher as any);

      expect(mockImage.rotate).toHaveBeenCalledWith(null);
    });

    it('Should skip operations for animations when appropriate', async () => {
      const mockImage = createMockSharp({ width: 800, height: 600, format: 'gif', pages: 5 });
      (SharpUtils.shouldSkipForAnimation as jest.Mock).mockReturnValue(true);
      const edits: ImageEdits = { flip: true };

      await EditApplicator.applyEdits(mockImage, edits, mockOriginFetcher as any);

      expect(mockImage.flip).not.toHaveBeenCalled();
    });

    it('Should defer resize when extract present', async () => {
      const mockImage = createMockSharp();
      const edits: ImageEdits = { resize: { width: 100 }, extract: { left: 0, top: 0, width: 50, height: 50 } };

      await EditApplicator.applyEdits(mockImage, edits, mockOriginFetcher as any);

      // Resize should be called once at the end (deferred)
      expect(mockImage.resize).toHaveBeenCalledTimes(1);
      expect(mockImage.resize).toHaveBeenCalledWith(edits.resize);
    });

    it('Should wrap non-ImageProcessingError in ImageProcessingError', async () => {
      const mockImage = createMockSharp();
      mockImage.metadata.mockRejectedValue(new Error('Sharp failed'));

      await expect(EditApplicator.applyEdits(mockImage, {}, mockOriginFetcher as any))
        .rejects.toThrow(ImageProcessingError);
    });

    it('Should rethrow ImageProcessingError as-is', async () => {
      const mockImage = createMockSharp();
      const originalError = new ImageProcessingError(400, 'TestError', 'Test message');
      mockImage.metadata.mockRejectedValue(originalError);

      await expect(EditApplicator.applyEdits(mockImage, {}, mockOriginFetcher as any))
        .rejects.toBe(originalError);
    });
  });

  describe('applyResize (via applyEdits)', () => {
    it('Should set default fit=INSIDE when resize undefined', async () => {
      const mockImage = createMockSharp();
      const edits: ImageEdits = {};

      await EditApplicator.applyEdits(mockImage, edits, mockOriginFetcher as any);

      expect(edits.resize).toEqual({ fit: ImageFitTypes.INSIDE });
    });

    it('Should apply resize with explicit width/height', async () => {
      const mockImage = createMockSharp();
      const edits: ImageEdits = { resize: { width: 200, height: 150 } };

      await EditApplicator.applyEdits(mockImage, edits, mockOriginFetcher as any);

      expect(mockImage.resize).toHaveBeenCalledWith({ width: 200, height: 150 });
    });

    it('Should calculate dimensions from ratio using provided width/height', async () => {
      const mockImage = createMockSharp();
      const edits: ImageEdits = { resize: { width: 100, height: 100, ratio: 0.5 } };

      await EditApplicator.applyEdits(mockImage, edits, mockOriginFetcher as any);

      expect(edits.resize.width).toBe(50);
      expect(edits.resize.height).toBe(50);
      expect(edits.resize.ratio).toBeUndefined();
    });

    it('Should calculate dimensions from ratio using image metadata', async () => {
      const mockImage = createMockSharp({ width: 800, height: 600, format: 'jpeg', pages: 1 });
      const edits: ImageEdits = { resize: { ratio: 0.5 } };

      await EditApplicator.applyEdits(mockImage, edits, mockOriginFetcher as any);

      expect(edits.resize.width).toBe(400);
      expect(edits.resize.height).toBe(300);
      expect(edits.resize.fit).toBe(ImageFitTypes.INSIDE);
    });
  });

  describe('applySharpen (via applyEdits)', () => {
    it('Should call sharpen with undefined when value is true', async () => {
      const mockImage = createMockSharp();
      const edits: ImageEdits = { sharpen: true };

      await EditApplicator.applyEdits(mockImage, edits, mockOriginFetcher as any);

      expect(mockImage.sharpen).toHaveBeenCalledWith(undefined);
    });

    it('Should call sharpen with explicit params when object provided', async () => {
      const mockImage = createMockSharp();
      const edits: ImageEdits = { sharpen: { sigma: 2, m1: 0.5 } };

      await EditApplicator.applyEdits(mockImage, edits, mockOriginFetcher as any);

      expect(mockImage.sharpen).toHaveBeenCalledWith({ sigma: 2, m1: 0.5 });
    });
  });

  describe('applyFormat (via applyEdits)', () => {
    it('Should use toFormat from edits when provided', async () => {
      const mockImage = createMockSharp();
      const edits: ImageEdits = { toFormat: 'png' };

      await EditApplicator.applyEdits(mockImage, edits, mockOriginFetcher as any);

      expect(mockImage.toFormat).toHaveBeenCalledWith('png', {});
    });

    it('Should fallback to metadata format when toFormat not provided', async () => {
      const mockImage = createMockSharp({ width: 800, height: 600, format: 'webp', pages: 1 });
      const edits: ImageEdits = {};

      await EditApplicator.applyEdits(mockImage, edits, mockOriginFetcher as any);

      expect(mockImage.toFormat).toHaveBeenCalledWith('webp', {});
    });

    it('Should apply quality option when provided', async () => {
      const mockImage = createMockSharp();
      const edits: ImageEdits = { toFormat: 'jpeg', quality: 80 };

      await EditApplicator.applyEdits(mockImage, edits, mockOriginFetcher as any);

      expect(mockImage.toFormat).toHaveBeenCalledWith('jpeg', { quality: 80 });
    });

    it('Should add compression=av1 for heif format', async () => {
      const mockImage = createMockSharp();
      const edits: ImageEdits = { toFormat: 'heif' };

      await EditApplicator.applyEdits(mockImage, edits, mockOriginFetcher as any);

      expect(mockImage.toFormat).toHaveBeenCalledWith('heif', { compression: 'av1' });
    });
  });

  describe('calcOverlaySizeOption', () => {
    it('Should calculate percentage-based position (positive)', () => {
      const result = EditApplicator.calcOverlaySizeOption('50p', 1000, 100);
      expect(result).toBe(500);
    });

    it('Should calculate percentage-based position (negative)', () => {
      const result = EditApplicator.calcOverlaySizeOption('-10p', 1000, 100);
      expect(result).toBe(800); // floor(1000 + (1000 * -10) / 100) - 100 = 900 - 100
    });

    it('Should calculate absolute position (positive)', () => {
      const result = EditApplicator.calcOverlaySizeOption(200, 1000, 100);
      expect(result).toBe(200);
    });

    it('Should calculate absolute position (negative)', () => {
      const result = EditApplicator.calcOverlaySizeOption(-50, 1000, 100);
      expect(result).toBe(850); // 1000 + (-50) - 100
    });
  });

  describe('smartCrop delegation', () => {
    it('Should delegate to SmartCropService.execute with params', async () => {
      const mockImage = createMockSharp();
      const smartCropParams = { faces: true, padding: 10 };
      const edits: ImageEdits = { smartCrop: smartCropParams };

      await EditApplicator.applyEdits(mockImage, edits, mockOriginFetcher as any);

      expect(mockExecute).toHaveBeenCalledWith(mockImage, smartCropParams);
    });

    it('Should not call SmartCropService when smartCrop is not in edits', async () => {
      const mockImage = createMockSharp();
      const edits: ImageEdits = { resize: { width: 100 } };

      await EditApplicator.applyEdits(mockImage, edits, mockOriginFetcher as any);

      expect(mockExecute).not.toHaveBeenCalled();
    });

    it('Should combine smart crop with other transformations', async () => {
      const mockImage = createMockSharp();
      const edits: ImageEdits = { smartCrop: { faces: true }, toFormat: 'webp' };

      await EditApplicator.applyEdits(mockImage, edits, mockOriginFetcher as any);

      expect(mockExecute).toHaveBeenCalled();
      expect(mockImage.toFormat).toHaveBeenCalledWith('webp', {});
    });
  });

  describe('normalizeSource', () => {
    const normalizeSource = (EditApplicator as any).normalizeSource.bind(EditApplicator);

    it('Should strip http:// and add https://', () => {
      const result = normalizeSource('http://example.com/image.jpg');
      expect(result).toBe('https://example.com/image.jpg');
    });

    it('Should strip https:// and add https://', () => {
      const result = normalizeSource('https://example.com/image.jpg');
      expect(result).toBe('https://example.com/image.jpg');
    });

    it('Should handle source without protocol', () => {
      const result = normalizeSource('example.com/image.jpg');
      expect(result).toBe('https://example.com/image.jpg');
    });
  });

  describe('contentModeration delegation', () => {
    it('Should delegate to ContentModerationService.execute with params', async () => {
      const mockImage = createMockSharp();
      const edits: ImageEdits = { contentModeration: true };

      await EditApplicator.applyEdits(mockImage, edits, mockOriginFetcher as any);

      expect(mockContentModerationExecute).toHaveBeenCalledWith(mockImage, true);
    });

    it('Should delegate with config object', async () => {
      const mockImage = createMockSharp();
      const config = { minConfidence: 60, blur: 100, moderationLabels: ['Smoking'] };
      const edits: ImageEdits = { contentModeration: config };

      await EditApplicator.applyEdits(mockImage, edits, mockOriginFetcher as any);

      expect(mockContentModerationExecute).toHaveBeenCalledWith(mockImage, config);
    });

    it('Should not call ContentModerationService when contentModeration is not in edits', async () => {
      const mockImage = createMockSharp();
      const edits: ImageEdits = { resize: { width: 100 } };

      await EditApplicator.applyEdits(mockImage, edits, mockOriginFetcher as any);

      expect(mockContentModerationExecute).not.toHaveBeenCalled();
    });

    it('Should skip contentModeration for animated images', async () => {
      const mockImage = createMockSharp({ width: 800, height: 600, format: 'gif', pages: 5 });
      const edits: ImageEdits = { contentModeration: true };

      await EditApplicator.applyEdits(mockImage, edits, mockOriginFetcher as any);

      expect(mockContentModerationExecute).not.toHaveBeenCalled();
    });

    it('Should combine contentModeration with other transformations', async () => {
      const mockImage = createMockSharp();
      const edits: ImageEdits = { contentModeration: true, toFormat: 'webp' };

      await EditApplicator.applyEdits(mockImage, edits, mockOriginFetcher as any);

      expect(mockContentModerationExecute).toHaveBeenCalled();
      expect(mockImage.toFormat).toHaveBeenCalledWith('webp', {});
    });
  });
  describe('watermark overlay shares the origin body budget with the primary image', () => {
    const OVERLAY_URL = 'https://overlay.example.com/logo.png';
    const watermark = (): ImageEdits => ({ composite: { source: 'overlay.example.com/logo.png', offSetArray: [0, 0, 0, undefined, undefined] } } as any);
    let overlayPng: Buffer;

    beforeAll(async () => {
      overlayPng = await sharp({ create: { width: 2, height: 2, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 1 } } }).png().toBuffer();
    });

    beforeEach(() => {
      jest.spyOn(CacheRegistry, 'getInstance').mockReturnValue({
        getOriginCache: () => ({ getContents: jest.fn().mockResolvedValue([{ originDomain: 'overlay.example.com' }]) }),
      } as any);
    });

    const imageWithComposite = () => {
      const image = createMockSharp();
      image.composite = jest.fn().mockReturnThis();
      image.clone = jest.fn(() => ({
        raw: () => ({ toBuffer: async () => ({ data: Buffer.alloc(0), info: { width: 800, height: 600 } }) }),
      }));
      return image;
    };

    it('fetches the overlay with the limit left after the primary and applies the composite', async () => {
      mockOriginFetcher.fetchImage.mockResolvedValue({ buffer: overlayPng, metadata: { size: overlayPng.length, format: 'png' } });
      const image = imageWithComposite();

      await EditApplicator.applyEdits(image, watermark(), mockOriginFetcher as any, 1000);

      expect(mockOriginFetcher.fetchImage).toHaveBeenCalledWith(OVERLAY_URL, undefined, undefined, ORIGIN_BODY_LIMIT_BYTES - 1000);
      expect(image.composite).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['exactly at', ORIGIN_BODY_LIMIT_BYTES],
      ['over', ORIGIN_BODY_LIMIT_BYTES + 1],
    ])('gives the overlay a zero budget when the primary is %s the limit', async (_label, primaryBytes) => {
      mockOriginFetcher.fetchImage.mockRejectedValue(new ImageProcessingError(502, 'OriginImageTooLarge', 'Origin image exceeds the maximum size'));
      const image = imageWithComposite();

      await expect(EditApplicator.applyEdits(image, watermark(), mockOriginFetcher as any, primaryBytes))
        .rejects.toMatchObject({ statusCode: 502, errorType: 'OverlayFetchError' });
      expect(mockOriginFetcher.fetchImage).toHaveBeenCalledWith(OVERLAY_URL, undefined, undefined, 0);
      expect(image.composite).not.toHaveBeenCalled();
    });

    it('rejects with OverlayFetchError (502) when the overlay does not fit in the remaining budget', async () => {
      const verbose = "Origin 'https://overlay.example.com/w.png' body of 2000 bytes exceeds the 1000 byte limit.";
      mockOriginFetcher.fetchImage.mockRejectedValue(new ImageProcessingError(502, 'OriginImageTooLarge', 'Origin image exceeds the maximum size', verbose));
      const image = imageWithComposite();

      await expect(EditApplicator.applyEdits(image, watermark(), mockOriginFetcher as any, 1000))
        .rejects.toMatchObject({ statusCode: 502, errorType: 'OverlayFetchError', verboseDescription: verbose });
      expect(image.composite).not.toHaveBeenCalled();
    });

    it('passes the full limit when no primary size is given', async () => {
      mockOriginFetcher.fetchImage.mockResolvedValue({ buffer: overlayPng, metadata: { size: overlayPng.length, format: 'png' } });

      await EditApplicator.applyEdits(imageWithComposite(), watermark(), mockOriginFetcher as any);

      expect(mockOriginFetcher.fetchImage).toHaveBeenCalledWith(OVERLAY_URL, undefined, undefined, ORIGIN_BODY_LIMIT_BYTES);
    });
  });

  // Runs the real Sharp pipeline and finds the red overlay in the rendered output.
  describe('watermark placement', () => {
    let redOverlay: Buffer;
    let wideRedOverlay: Buffer;
    const red = (width: number, height: number) =>
      sharp({ create: { width, height, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 1 } } }).png().toBuffer();

    beforeAll(async () => {
      redOverlay = await red(50, 50);
      wideRedOverlay = await red(100, 50);
    });

    beforeEach(() => {
      jest.spyOn(CacheRegistry, 'getInstance').mockReturnValue({
        getOriginCache: () => ({ getContents: jest.fn().mockResolvedValue([{ originDomain: 'overlay.example.com' }]) }),
      } as any);
      mockOriginFetcher.fetchImage.mockResolvedValue({ buffer: redOverlay, metadata: { size: redOverlay.length, format: 'png' } });
      // Pass the real allow-list check through to Sharp for generic edits such as extract.
      (SharpUtils.isAllowedTransformation as jest.Mock).mockImplementation((op: string) => op === 'extract');
    });

    const render = async (width: number, height: number, edits: Record<string, unknown>) => {
      const source = await sharp({ create: { width, height, channels: 3, background: { r: 240, g: 240, b: 240 } } }).png().toBuffer();
      const image = sharp(source);
      await EditApplicator.applyEdits(image, { toFormat: 'png', ...edits } as ImageEdits, mockOriginFetcher as any);
      const { data, info } = await sharp(await image.toBuffer()).raw().toBuffer({ resolveWithObject: true });
      let minX = Infinity, minY = Infinity, maxX = -1, maxY = -1;
      for (let y = 0; y < info.height; y++) {
        for (let x = 0; x < info.width; x++) {
          const i = (y * info.width + x) * info.channels;
          if (data[i] > 200 && data[i + 1] < 60 && data[i + 2] < 60) {
            minX = Math.min(minX, x); minY = Math.min(minY, y);
            maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
          }
        }
      }
      return { width: info.width, height: info.height, x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
    };

    const watermark = (offSetArray: unknown[]) => ({ composite: { source: 'overlay.example.com/logo.png', offSetArray } });

    it('reads the first offset as x (left) and the second as y (top)', async () => {
      const out = await render(1000, 500, watermark([100, 20, 0, 0.05, null]));

      expect(out).toMatchObject({ x: 100, y: 20, w: 50 });
    });

    it('measures percentage offsets and size ratios against the resized output', async () => {
      const out = await render(3000, 2000, { ...watermark(['10p', '20p', 0, 0.01, 0.01]), resize: { width: 980, fit: 'cover' } });

      // box 10x7, the square overlay fits as 7x7
      expect(out).toMatchObject({ width: 980, height: 653, x: 98, y: 130, w: 7, h: 7 });
    });

    it('places negative offsets from the bottom-right edge of the resized output', async () => {
      const out = await render(3000, 2000, { ...watermark([-10, -10, 0, 0.02, 0.02]), resize: { width: 980 } });

      // box 20x13, the square overlay fits as 13x13
      expect(out).toMatchObject({ width: 980, height: 653, w: 13, h: 13 });
      expect(out.x + out.w).toBe(980 - 10);
      expect(out.y + out.h).toBe(653 - 10);
    });

    it('measures against the cropped and resized output when extract is present', async () => {
      const out = await render(2000, 2000, {
        ...watermark(['50p', '50p', 0, 0.1, 0.1]),
        extract: { left: 0, top: 0, width: 1000, height: 500 },
        resize: { width: 400 },
      });

      // box 40x20, the square overlay fits as 20x20
      expect(out).toMatchObject({ width: 400, height: 200, x: 200, y: 100, w: 20, h: 20 });
    });

    describe('keeps the watermark aspect ratio', () => {
      it('scales the height along with widthRatio alone', async () => {
        const out = await render(1000, 500, watermark([0, 0, 0, 0.1, null]));

        expect(out).toMatchObject({ w: 100, h: 100 });
      });

      it('scales the width along with heightRatio alone', async () => {
        const out = await render(1000, 500, watermark([0, 0, 0, null, 0.2]));

        expect(out).toMatchObject({ w: 100, h: 100 });
      });

      it('fits a square watermark into a wide box from both ratios', async () => {
        const out = await render(1000, 500, watermark([0, 0, 0, 0.2, 0.1]));

        expect(out).toMatchObject({ w: 50, h: 50 });
      });

      it('fits a wide watermark into a tall box from both ratios', async () => {
        mockOriginFetcher.fetchImage.mockResolvedValue({ buffer: wideRedOverlay, metadata: { size: wideRedOverlay.length, format: 'png' } });

        const out = await render(1000, 500, watermark([0, 0, 0, 0.1, 0.2]));

        expect(out).toMatchObject({ w: 100, h: 50 });
      });
    });
  });
});
