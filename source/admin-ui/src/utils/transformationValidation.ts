// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { transformationSchemas, forEachExpression, getExpressionParameters, mapExpressions } from '@data-models';

/**
 * Validates a transformation value with the data-models schemas. Path parameter expressions ("{left}+{width}")
 * are checked for syntax and then stand in as a sample number, like the API does.
 */
export const validateTransformationValue = (transformationType: string, value: any) => {
  const syntaxErrors: string[] = [];
  forEachExpression(value, expression => {
    try {
      getExpressionParameters(expression);
    } catch (e) {
      syntaxErrors.push(e instanceof Error ? e.message : 'Invalid expression');
    }
  });
  if (syntaxErrors.length > 0) {
    return { success: false as const, error: { issues: syntaxErrors.map(message => ({ message })) } };
  }

  const schema = transformationSchemas[transformationType as keyof typeof transformationSchemas];
  if (!schema) {
    return { success: true, data: value };
  }

  const result = schema.safeParse(mapExpressions(value, () => 100));
  return result.success ? { success: true as const, data: value } : result;
};

/**
 * Parses a field that accepts a number or a path parameter expression: numbers stay numbers,
 * anything containing { is kept as an expression string, empty input gives undefined.
 */
export const parseNumberOrExpression = (input: string): number | string | undefined => {
  const trimmed = input.trim();
  if (trimmed === '') return undefined;
  if (trimmed.includes('{')) return trimmed;
  const number = Number(trimmed);
  return Number.isFinite(number) ? number : trimmed;
};

/** Expression for a - b that stays readable when either side is an expression; numbers are subtracted directly. */
export const subtractValues = (a: number | string, b: number | string): number | string => {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  const wrap = (v: number | string) => (typeof v === 'string' && /[+\-*/]/.test(v) ? `(${v})` : String(v));
  // "{left}+{width}" - "{left}" -> "{width}"
  if (typeof a === 'string' && typeof b === 'string' && a.replace(/\s/g, '').startsWith(`${b.replace(/\s/g, '')}+`)) {
    return a.replace(/\s/g, '').slice(b.replace(/\s/g, '').length + 1);
  }
  return `${wrap(a)}-${wrap(b)}`;
};

/** Expression for a + b; numbers are added directly. */
export const addValues = (a: number | string, b: number | string): number | string =>
  typeof a === 'number' && typeof b === 'number' ? a + b : `${a}+${b}`;

// Get validation constraints for UI
export const getValidationConstraints = (transformationType: string) => {
  switch (transformationType) {
    case 'quality':
      return { min: 1, max: 100, step: 1, type: 'integer' };
    case 'blur':
      return { min: 0.3, max: 1000, step: 0.1, type: 'decimal' };
    case 'rotate':
      return { min: -360, max: 360, step: 1, type: 'integer' };
    case 'resize':
      return { 
        width: { min: 1, max: 4000, step: 1, type: 'integer' },
        height: { min: 1, max: 4000, step: 1, type: 'integer' }
      };
    case 'extract':
      return { min: 0, max: 10000, step: 1, type: 'integer' };
    case 'convolve':
      return { kernelLength: 9, type: 'integer' };
    default:
      return {};
  }
};