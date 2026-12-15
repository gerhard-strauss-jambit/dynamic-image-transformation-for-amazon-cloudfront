// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { PathMappingCache, PathMapping } from '../../../services/cache/domain/path-mapping-cache';
import { DDBDriver } from '../../../services/database/ddb-driver.interface';
import { mockPathMapping } from '../__mocks__/test-fixtures';

// Mock the database module
jest.mock('../../../services/database', () => ({
  ddbDriver: {
    instance: {}
  }
}));

describe('PathMappingCache', () => {
  let pathMappingCache: PathMappingCache;
  
  const testPath = '/images/products';
  const testPathMapping = mockPathMapping;

  beforeEach(() => {
    jest.clearAllMocks();
    pathMappingCache = new PathMappingCache();
  });

  describe('regex segments (path parameters)', () => {
    const crop: PathMapping = {
      pathPattern: '/auto_980/(?<width>[0-9]+)_(?<height>[0-9]+)_(?<left>[0-9]+)_(?<top>[0-9]+)/*',
      originId: 'origin-crop',
      policyId: 'policy-crop'
    };

    it('matches and returns the captured parameters', async () => {
      await pathMappingCache.cachePathMapping(crop);
      const result = await pathMappingCache.findBestMatchWithParameters('/auto_980/2400_1350_0_125/2026/a.jpg');
      expect(result?.mapping).toEqual(crop);
      expect(result?.pathParameters).toMatchObject({ width: '2400', height: '1350', left: '0', top: '125', '4': '125' });
    });

    it('does not match a segment the regex rejects', async () => {
      await pathMappingCache.cachePathMapping(crop);
      expect(await pathMappingCache.findBestMatch('/auto_980/abc/a.jpg')).toBeNull();
    });

    it('matches the literal prefix case-insensitively and keeps the parameter case', async () => {
      await pathMappingCache.cachePathMapping({ pathPattern: '/img/(?<id>[a-z]+)/*', originId: 'o' });
      const result = await pathMappingCache.findBestMatchWithParameters('/IMG/AbC/x.jpg');
      expect(result?.pathParameters.id).toBe('AbC');
    });

    it('prefers an exact segment over a regex segment over a wildcard at the same depth', async () => {
      await pathMappingCache.cachePathMapping({ pathPattern: '/a/*', originId: 'wildcard' });
      await pathMappingCache.cachePathMapping({ pathPattern: '/a/([0-9]+)/*', originId: 'regex' });
      await pathMappingCache.cachePathMapping({ pathPattern: '/a/42/*', originId: 'exact' });

      expect((await pathMappingCache.findBestMatch('/a/42/x.jpg'))?.originId).toBe('exact');
      expect((await pathMappingCache.findBestMatch('/a/7/x.jpg'))?.originId).toBe('regex');
      expect((await pathMappingCache.findBestMatch('/a/b/x.jpg'))?.originId).toBe('wildcard');
    });

    it('returns no parameters for plain patterns', async () => {
      await pathMappingCache.cachePathMapping({ pathPattern: '/images/*', originId: 'o' });
      expect((await pathMappingCache.findBestMatchWithParameters('/images/a.jpg'))?.pathParameters).toEqual({});
    });
  });

  describe('findBestMatch', () => {
    it('should return null when path mapping not found in cache', async () => {
      const result = await pathMappingCache.findBestMatch(testPath);
      expect(result).toBeNull();
    });

    it('should return path mapping when found in cache', async () => {
      // Pre-populate cache
      await pathMappingCache.cachePathMapping(testPathMapping);
      
      const result = await pathMappingCache.findBestMatch(testPathMapping.pathPattern);
      expect(result).toEqual(testPathMapping);
    });
  });

  describe('cache management', () => {
    it('should manually cache path mapping', async () => {
      await expect(pathMappingCache.cachePathMapping(testPathMapping)).resolves.not.toThrow();
    });
  });

  describe('invalidatePathMapping', () => {
    it('should remove path mapping from cache', async () => {
      // First, populate the cache
      await pathMappingCache.cachePathMapping(testPathMapping);
      let result = await pathMappingCache.findBestMatch(testPathMapping.pathPattern);
      expect(result).toEqual(testPathMapping);
      
      // Invalidate the cache
      await pathMappingCache.invalidatePathMapping(testPathMapping.pathPattern);
      
      // Verify mapping is no longer in cache
      result = await pathMappingCache.findBestMatch(testPathMapping.pathPattern);
      expect(result).toBeNull();
    });
  });

  describe('bulkCachePathMappings', () => {
    it('should cache multiple path mappings', async () => {
      const mappings = [testPathMapping, { pathPattern: '/api/*', originId: 'origin-2', policyId: 'policy-2' }];
      
      await pathMappingCache.bulkCachePathMappings(mappings);
      
      const result1 = await pathMappingCache.findBestMatch(testPathMapping.pathPattern);
      const result2 = await pathMappingCache.findBestMatch('/api/test');
      
      expect(result1).toEqual(testPathMapping);
      expect(result2).toEqual(mappings[1]);
    });
  });
});