// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import {
  evaluateExpression,
  findMissingParameters,
  getExpressionParameters,
  getParameterNames,
  getReferencedParameters,
  hasRegexSegments,
  matchPathPattern,
  normalizePathPattern,
  parsePathPattern,
  resolveParameters,
  stripMatchedSegments,
  validatePathPattern,
} from '../path-parameters';
import { validateMappingCreate, validateTransformationPolicyCreate } from '../index';

const EXAMPLE = '/auto_980/(?<width>[0-9]+)_(?<height>[0-9]+)_(?<left>[0-9]+)_(?<top>[0-9]+)/*';
const EXAMPLE_PATH = '/auto_980/2400_1350_0_125/2026/04/14/fc01c019-f304-43c6-8b48-21a72eb74caa.jpg';

describe('path patterns', () => {
  it('parses literal, regex and wildcard segments', () => {
    expect(parsePathPattern(EXAMPLE).map((s) => s.type)).toEqual(['literal', 'regex', 'wildcard']);
    expect(hasRegexSegments(EXAMPLE)).toBe(true);
    expect(hasRegexSegments('/api/*')).toBe(false);
  });

  it('lists named and positional parameters', () => {
    expect(getParameterNames(EXAMPLE)).toEqual(['width', 'height', 'left', 'top', '1', '2', '3', '4']);
    expect(getParameterNames('/a/([0-9]+)/(?<b>x+)/*')).toEqual(['1', 'b', '2']);
    expect(getParameterNames('/api/*')).toEqual([]);
    expect(getParameterNames(undefined)).toEqual([]);
  });

  it.each([
    ['/(?<a>[0-9]+)/*', 'must start with a literal'],
    ['/a/(?<x>[0-9]+)/(?<x>[0-9]+)/*', 'more than once'],
    ['/a/([0-9]+)/*/b', 'last segment'],
    ['/a/(unclosed/*', 'not a valid regular expression'],
    ['/a/([/*', 'not a valid regular expression'],
    ['/a/((a+)+)/*', 'nested quantifiers'],
    ['/a/((\\d*)*)/*', 'nested quantifiers'],
    ['/a/(a)\\1/*', 'back-references'],
    ['/a/hello world/*', 'neither a literal'],
    [`/a/(${'x'.repeat(200)})/*`, 'longer than'],
    ['/a/' + '(x)'.repeat(10) + '/*', 'At most 9'],
  ])('rejects %s', (pattern, message) => {
    expect(validatePathPattern(pattern)).toContain(message);
  });

  it('accepts the example and plain patterns', () => {
    expect(validatePathPattern(EXAMPLE)).toBeNull();
    expect(validatePathPattern('/api/v1/*')).toBeNull();
    expect(validatePathPattern('/a/(?:x|y)?([0-9]{1,4})/*')).toBeNull();
  });

  it('normalizes literal segments only', () => {
    expect(normalizePathPattern('/Auto_980/(?<W>\\D+)/*/')).toBe('auto_980/(?<W>\\D+)/*');
  });
});

describe('matchPathPattern', () => {
  it('captures parameters and counts consumed segments', () => {
    expect({ ...matchPathPattern(EXAMPLE, EXAMPLE_PATH), params: { ...matchPathPattern(EXAMPLE, EXAMPLE_PATH)?.params } }).toEqual({
      params: { width: '2400', height: '1350', left: '0', top: '125', '1': '2400', '2': '1350', '3': '0', '4': '125' },
      consumedSegments: 2,
    });
  });

  it('matches literals case-insensitively and keeps the parameter case', () => {
    expect(matchPathPattern('/Img/(?<id>[a-z]+)/*', '/IMG/AbC/x.jpg')?.params.id).toBe('AbC');
  });

  it('requires the regex to match the whole segment', () => {
    expect(matchPathPattern(EXAMPLE, '/auto_980/2400_1350_0_125x/a.jpg')).toBeNull();
    expect(matchPathPattern(EXAMPLE, '/auto_980/abc/a.jpg')).toBeNull();
  });

  it('requires a segment after a trailing *', () => {
    expect(matchPathPattern(EXAMPLE, '/auto_980/1_2_3_4')).toBeNull();
    const m = matchPathPattern('/a/([0-9]+)', '/a/12/more');
    expect({ ...m?.params }).toEqual({ '1': '12' });
    expect(m?.consumedSegments).toBe(2);
  });

  it('strips matched segments', () => {
    expect(stripMatchedSegments(EXAMPLE, EXAMPLE_PATH)).toBe('/2026/04/14/fc01c019-f304-43c6-8b48-21a72eb74caa.jpg');
    expect(stripMatchedSegments(EXAMPLE, '/other/a.jpg')).toBe('/other/a.jpg');
  });
});

describe('expressions', () => {
  const params = { width: '2400', height: '1350', left: '0', top: '125', '1': '2400' };

  it.each([
    ['{left}+{width}', 2400],
    ['{top} + {height}', 1475],
    ['2 + 3 * 4', 14],
    ['(2 + 3) * 4', 20],
    ['-{top} + 200', 75],
    ['{width} / 3', 800],
    ['{height} / 4', 338],
    ['min({width}, 1000)', 1000],
    ['max({left}, 10, 5)', 10],
    ['round({height} * 0.5)', 675],
    ['{1} * 2', 4800],
  ])('evaluates %s', (expression, expected) => {
    expect(evaluateExpression(expression, params)).toBe(expected);
  });

  it.each([
    ['{depth}', 'not provided'],
    ['{width} / 0', 'Division by zero'],
    ['{width} +', 'Unexpected end'],
    ['{width}; process.exit()', 'Unexpected'],
    ['constructor({width})', 'Unexpected'],
    ['{__proto__}', 'not provided'],
    ['{a b}', 'Invalid parameter name'],
    ['x'.repeat(201), 'longer than'],
  ])('rejects %s', (expression, message) => {
    expect(() => evaluateExpression(expression, params)).toThrow(message);
  });

  it('rejects non-numeric parameter values', () => {
    expect(() => evaluateExpression('{id}', { id: 'abc' })).toThrow('not a number');
  });

  it('collects referenced parameters', () => {
    expect(getExpressionParameters('{left} + {width} - min({left}, 3)')).toEqual(['left', 'width']);
  });

  it('resolves nested values without touching the input', () => {
    const value = { width: '{width} / 2', fit: 'cover', list: ['{left}', 7] };
    expect(resolveParameters(value, params)).toEqual({ width: 1200, fit: 'cover', list: [0, 7] });
    expect(value.width).toBe('{width} / 2');
  });
});

describe('policy and mapping integration', () => {
  const policyJSON = {
    transformations: [
      { transformation: 'extract', value: ['{left}', '{top}', '{left}+{width}', '{top}+{height}'] },
      { transformation: 'resize', value: { width: 980 } },
    ],
  };

  it('accepts the example policy and keeps the expressions', () => {
    const result = validateTransformationPolicyCreate({ policyName: 'crop', policyJSON });
    expect(result.success).toBe(true);
    expect(result.data?.policyJSON.transformations?.[0].value).toEqual(policyJSON.transformations[0].value);
  });

  it('reports expression syntax errors at the value path', () => {
    const result = validateTransformationPolicyCreate({
      policyName: 'crop',
      policyJSON: { transformations: [{ transformation: 'extract', value: ['{left}', '{top}', '{left}+', 4] }] },
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].path).toEqual(['policyJSON', 'transformations', 0, 'value', 2]);
  });

  it('still validates the shape of values that use expressions', () => {
    const result = validateTransformationPolicyCreate({
      policyName: 'crop',
      policyJSON: { transformations: [{ transformation: 'extract', value: ['{left}', '{top}'] }] },
    });
    expect(result.success).toBe(false);
  });

  it('finds referenced and missing parameters', () => {
    expect(getReferencedParameters(policyJSON)).toEqual(['left', 'top', 'width', 'height']);
    expect(findMissingParameters(EXAMPLE, policyJSON)).toEqual([]);
    expect(findMissingParameters('/auto_980/(?<width>[0-9]+)/*', policyJSON)).toEqual(['left', 'top', 'height']);
    expect(findMissingParameters('/api/*', { transformations: [{ transformation: 'resize', value: { width: 9 } }] })).toEqual([]);
  });

  it('accepts a mapping with the example pattern', () => {
    const result = validateMappingCreate({
      mappingName: 'auto 980',
      pathPattern: EXAMPLE,
      stripPathPattern: true,
      originId: '550e8400-e29b-41d4-a716-446655440000',
    });
    expect(result.success).toBe(true);
  });

  it('rejects a mapping with an invalid regex segment', () => {
    const result = validateMappingCreate({
      mappingName: 'bad',
      pathPattern: '/a/((a+)+)/*',
      originId: '550e8400-e29b-41d4-a716-446655440000',
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].message).toContain('nested quantifiers');
  });
});
