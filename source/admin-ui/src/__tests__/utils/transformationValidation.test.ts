// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect, vi } from 'vitest';
import {
  validateTransformationValue,
  getValidationConstraints,
  parseNumberOrExpression,
  subtractValues,
  addValues
} from '../../utils/transformationValidation';

vi.mock('@data-models', async () => {
  const pathParameters = await vi.importActual<any>('../../../../data-models/path-parameters');
  return {
    ...pathParameters,
    transformationSchemas: {
      quality: { safeParse: vi.fn() },
      blur: { safeParse: vi.fn() },
      rotate: { safeParse: vi.fn() }
    }
  };
});

describe('transformationValidation - Core Validation Infrastructure', () => {
  describe('validateTransformationValue', () => {
    it('should return success for unknown transformation types', async () => {
      const result = validateTransformationValue('unknown', 50);
      
      expect(result.success).toBe(true);
      expect(result.data).toBe(50);
    });

    it('should validate using schema when available', async () => {
      const { transformationSchemas } = await import('@data-models');
      vi.mocked(transformationSchemas.quality.safeParse).mockReturnValue({ success: true, data: 80 });

      const result = validateTransformationValue('quality', 80);

      expect(transformationSchemas.quality.safeParse).toHaveBeenCalledWith(80);
      expect(result.success).toBe(true);
    });
  });

  describe('path parameter expressions', () => {
    it('validates the value with expressions replaced by a sample number and keeps the expressions', async () => {
      const { transformationSchemas } = await import('@data-models');
      vi.mocked(transformationSchemas.quality.safeParse).mockReturnValue({ success: true, data: 100 });

      const result = validateTransformationValue('quality', '{q}');

      expect(transformationSchemas.quality.safeParse).toHaveBeenCalledWith(100);
      expect(result).toEqual({ success: true, data: '{q}' });
    });

    it('reports expression syntax errors', () => {
      const result = validateTransformationValue('quality', '{q} +');
      expect(result.success).toBe(false);
      expect((result as any).error.issues[0].message).toContain('Unexpected end');
    });

    it('parses numbers and expressions from inputs', () => {
      expect(parseNumberOrExpression('42')).toBe(42);
      expect(parseNumberOrExpression(' {left} ')).toBe('{left}');
      expect(parseNumberOrExpression('')).toBeUndefined();
    });

    it('converts between width/height and right/bottom', () => {
      expect(addValues(10, 20)).toBe(30);
      expect(addValues('{left}', '{width}')).toBe('{left}+{width}');
      expect(subtractValues(30, 10)).toBe(20);
      expect(subtractValues('{left}+{width}', '{left}')).toBe('{width}');
      expect(subtractValues('{right}', 5)).toBe('{right}-5');
    });
  });

  describe('getValidationConstraints', () => {
    it('should return quality constraints', () => {
      const constraints = getValidationConstraints('quality');
      
      expect(constraints).toEqual({ min: 1, max: 100, step: 1, type: 'integer' });
    });

    it('should return resize constraints with width and height', () => {
      const constraints = getValidationConstraints('resize');
      
      expect(constraints).toEqual({
        width: { min: 1, max: 4000, step: 1, type: 'integer' },
        height: { min: 1, max: 4000, step: 1, type: 'integer' }
      });
    });

    it('should return empty object for unknown types', () => {
      const constraints = getValidationConstraints('unknown');
      
      expect(constraints).toEqual({});
    });
  });
});
