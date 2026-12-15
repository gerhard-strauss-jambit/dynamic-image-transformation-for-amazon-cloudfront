// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { Request } from 'express';
import { stripMatchedSegments } from '@dit/data-models';
import { OriginConfiguration } from '../cache/domain/origin-cache';

export class UrlBuilder {
  /**
   * @param stripPattern path pattern of the matched mapping; when given, its literal prefix is
   *        removed from the request path before the origin path is applied.
   */
  static buildOriginUrl(req: Request, originResult: OriginConfiguration, stripPattern?: string): string {
    const requestPath = stripPattern ? this.stripPathPattern(req.path, stripPattern) : req.path;
    const path = this.buildFullPath(requestPath, originResult);
    return originResult.originDomain + path;
  }

  // Removes the segments matched by the pattern from the start of the request path
  // (/api/* + /API/x/Img.png -> /x/Img.png, /a/([0-9]+)/* + /a/12/x.png -> /x.png). Literal segments compare
  // case-insensitively, a regex segment matches one whole segment, the trailing "*" keeps the rest; the remaining
  // path keeps its case. If the pattern does not match, the path is returned unchanged.
  static stripPathPattern(requestPath: string, pathPattern: string): string {
    return stripMatchedSegments(pathPattern, requestPath);
  }

  // originPath is spliced in before the filename and the request's directory prefix is kept
  // (/a/img.png + /o -> /a/o/img.png). Pinned by url-builder.test.ts; changing it breaks deployed originPath users.
  private static buildFullPath(requestPath: string, originResult: OriginConfiguration): string {
    const { directory, filename } = this.splitPath(requestPath);
    const startsWithSlash = requestPath.startsWith('/');
    const segments = [];
    
    if (directory) {
      segments.push(directory);
    }
    
    if (originResult.originPath) {
      segments.push(originResult.originPath);
    }
    
    if (filename) {
      segments.push(filename);
    }
    
    const result = this.joinPathSegments(...segments);
    return startsWithSlash && !result.startsWith('/') ? '/' + result : result;
  }

  private static joinPathSegments(...segments: string[]): string {
    const filtered = segments.filter(s => s.length > 0);
    if (filtered.length === 0) return '';
    
    const normalized = filtered.map((segment, index) => {
      let result = segment;
      if (index > 0 && result.startsWith('/')) {
        result = result.substring(1);
      }
      if (index < filtered.length - 1 && result.endsWith('/')) {
        result = result.slice(0, -1);
      }
      return result;
    });
    
    return normalized.join('/');
  }

  private static splitPath(fullPath: string): { directory: string; filename: string } {
    const lastSlashIndex = fullPath.lastIndexOf('/');
    
    if (lastSlashIndex === -1) {
      return { directory: '', filename: fullPath };
    }
    
    if (lastSlashIndex === fullPath.length - 1) {
      return { directory: fullPath.slice(0, -1), filename: '' };
    }
    
    return {
      directory: fullPath.substring(0, lastSlashIndex),
      filename: fullPath.substring(lastSlashIndex + 1)
    };
  }
}
