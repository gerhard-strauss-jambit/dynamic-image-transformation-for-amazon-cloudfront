// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

export {
  validateMapping,
  validateMappingCreate,
  validateMappingUpdate,
  type Mapping,
  type MappingCreate,
  type MappingUpdate,
} from "./mappings";
export {
  validateOrigin,
  validateOriginCreate,
  validateOriginUpdate,
  type Origin,
  type OriginCreate,
  type OriginUpdate,
} from "./origin";
export {
  type PaginatedMappingResponse,
  type PaginatedOriginResponse,
  type PaginatedPolicyResponse,
} from "./pagination";
export {
  validateTransformationPolicy,
  validateTransformationPolicyCreate,
  validateTransformationPolicyUpdate,
  type TransformationPolicy,
  type TransformationPolicyCreate,
  type TransformationPolicyUpdate,
  transformationSchemas,
  outputSchemas,
  fallbackSchemas,
} from "./transformation-policy";
export {
  parsePathPattern,
  validatePathPattern,
  hasRegexSegments,
  getParameterNames,
  normalizePathPattern,
  matchPathPattern,
  stripMatchedSegments,
  isExpression,
  parseExpression,
  evaluateExpression,
  getExpressionParameters,
  forEachExpression,
  mapExpressions,
  resolveParameters,
  getReferencedParameters,
  findMissingParameters,
  PathPatternError,
  ExpressionError,
  PATH_PARAMETER_MAX_GROUPS,
  EXPRESSION_MAX_LENGTH,
  type PathPatternSegment,
  type PathParameters,
  type PathPatternMatch,
} from "./path-parameters";
