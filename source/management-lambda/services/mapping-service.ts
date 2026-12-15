// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import {
  type Mapping,
  MappingCreate,
  MappingUpdate,
  validateMapping,
  validateMappingCreate,
  validateMappingUpdate,
  findMissingParameters,
} from "../../data-models";
import { BadRequestError, normalizeHostPattern, normalizeName, normalizePathPattern } from "../common";
import { MappingDAO, TransformationPolicyDAO } from "../dao";
import { DBEntityType, DBMapping, KeyRecord } from "../interfaces";
import { BaseService, UniqueKey } from "./base-service";

export class MappingService extends BaseService<DBMapping, Mapping> {
  /** Loads a policy's JSON, or null when it does not exist. Replaceable in tests. */
  loadPolicyJSON: (policyId: string) => Promise<unknown | null>;

  constructor(tableName?: string, ddbDocClient?: DynamoDBDocumentClient) {
    super(new MappingDAO(tableName, ddbDocClient));
    const policyDAO = new TransformationPolicyDAO(tableName, ddbDocClient);
    this.loadPolicyJSON = async (policyId) => {
      const policy = await policyDAO.get(policyId);
      return policy ? JSON.parse(policy.Data.policyJSON as string) : null;
    };
  }

  async create(createRequest: unknown): Promise<Mapping> {
    await this.assertPolicyParametersProvided(this.validateCreateRequest(createRequest));
    return super.create(createRequest);
  }

  async update(id: unknown, updateRequest: unknown): Promise<Mapping> {
    const validatedId = this.validateId(id);
    const validatedRequest = this.validateUpdateRequest(updateRequest);

    const { entity, existing } = await this.buildUpdatedEntity(validatedId, validatedRequest);

    const result = validateMapping(entity);
    if (!result.success) {
      throw new BadRequestError(result.error.issues[0].message);
    }

    await this.assertPolicyParametersProvided(entity);
    await this.assertUnique(entity, existing);
    await this.saveEntity(entity);
    return entity;
  }

  /** The mapping's path pattern must provide every path parameter its policy references. */
  private async assertPolicyParametersProvided(mapping: { pathPattern?: string; policyId?: string }): Promise<void> {
    if (!mapping.policyId) return;
    const policyJSON = await this.loadPolicyJSON(mapping.policyId);
    if (policyJSON === null) return; // a missing policy is reported by the mapping DAO's existence check
    const missing = findMissingParameters(mapping.pathPattern, policyJSON);
    if (missing.length > 0) {
      const names = missing.map((name) => `{${name}}`).join(", ");
      throw new BadRequestError(
        mapping.pathPattern
          ? `The selected policy uses the path parameters ${names}, which the path pattern does not provide`
          : `The selected policy uses the path parameters ${names}; it can only be used with a path pattern that captures them`
      );
    }
  }

  protected getUniqueKeys(mapping: Mapping): UniqueKey[] {
    const patternIn = (type: DBEntityType) => (record: KeyRecord) => record.GSI1PK === type ? record.GSI1SK : undefined;
    return [
      {
        field: "mappingName",
        value: mapping.mappingName,
        normalize: normalizeName,
        storedValue: (record) => record.mappingName,
        label: "A mapping named",
      },
      {
        field: "pathPattern",
        value: mapping.pathPattern,
        normalize: normalizePathPattern,
        storedValue: patternIn(DBEntityType.PATH_MAPPING),
        label: "A path mapping with pattern",
      },
      {
        field: "hostHeaderPattern",
        value: mapping.hostHeaderPattern,
        normalize: normalizeHostPattern,
        storedValue: patternIn(DBEntityType.HOST_HEADER_MAPPING),
        label: "A host header mapping with pattern",
      },
    ];
  }

  protected validateUpdateRequest(updateRequest: unknown): MappingUpdate {
    return this.validateRequest<MappingUpdate>(validateMappingUpdate, updateRequest);
  }

  protected validateCreateRequest(createRequest: unknown): MappingCreate {
    return this.validateRequest<MappingCreate>(validateMappingCreate, createRequest);
  }
}
