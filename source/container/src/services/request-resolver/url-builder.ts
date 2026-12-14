// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { Request } from 'express';
import { OriginConfiguration } from '../cache/domain/origin-cache';

export class UrlBuilder {
  /**
   * @param stripPattern path pattern of the matched mapping; when given, its literal prefix is
   *        removed from the request path before the origin path is prepended.
   */
  static buildOriginUrl(req: Request, originResult: OriginConfiguration, stripPattern?: string): string {
    const requestPath = stripPattern ? this.stripPathPattern(req.path, stripPattern) : req.path;
    const path = this.buildFullPath(requestPath, originResult);
    return originResult.originDomain + path;
  }

  // Removes the literal segments of the matched pattern from the start of the request path
  // (/api/* + /API/x/Img.png -> /x/Img.png). A wildcard segment consumes one request segment, the
  // trailing "*" keeps the rest. Segments compare case-insensitively like the mapping lookup,
  // the remaining path keeps its case. If the prefix does not match, the path is returned unchanged.
  static stripPathPattern(requestPath: string, pathPattern: string): string {
    const split = (p: string) => p.split('/').filter(s => s.length > 0);
    const patternSegments = split(pathPattern);
    if (patternSegments[patternSegments.length - 1] === '*') {
      patternSegments.pop();
    }
    if (patternSegments.length === 0) {
      return requestPath;
    }

    const requestSegments = split(requestPath);
    if (requestSegments.length < patternSegments.length) {
      return requestPath;
    }
    const matches = patternSegments.every(
      (segment, i) => segment === '*' || segment.toLowerCase() === requestSegments[i].toLowerCase()
    );
    if (!matches) {
      return requestPath;
    }

    const rest = requestSegments.slice(patternSegments.length);
    const trailingSlash = rest.length > 0 && requestPath.endsWith('/');
    return '/' + rest.join('/') + (trailingSlash ? '/' : '');
  }

  // originPath is the base location on the origin, so it is prepended to the whole request path
  // (/a/img.png + /o -> /o/a/img.png), matching the Admin UI's "path to append to the origin domain name".
  private static buildFullPath(requestPath: string, originResult: OriginConfiguration): string {
    const startsWithSlash = requestPath.startsWith('/');
    // A bare "/" request adds nothing below the origin path.
    const resourcePath = requestPath === '/' && originResult.originPath ? '' : requestPath;

    const result = this.joinPathSegments(originResult.originPath ?? '', resourcePath);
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
}
