// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import {
  type TransformationPolicy,
  type TransformationPolicyCreate,
  type TransformationPolicyUpdate,
  findMissingParameters,
  getReferencedParameters,
  validateTransformationPolicyCreate,
  validateTransformationPolicyUpdate,
} from "../../data-models";
import { BadRequestError, normalizeName } from "../common";
import { TransformationPolicyDAO } from "../dao";
import { DBTransformationPolicy } from "../interfaces";
import { BaseService, UniqueKey } from "./base-service";

export class TransformationPolicyService extends BaseService<DBTransformationPolicy, TransformationPolicy> {
  constructor(tableName?: string, ddbDocClient?: DynamoDBDocumentClient) {
    super(new TransformationPolicyDAO(tableName, ddbDocClient));
  }

  async create(createRequest: unknown): Promise<TransformationPolicy> {
    const request = this.validateCreateRequest(createRequest);
    assertDefaultWithoutParameters(request.isDefault, request.policyJSON);
    return super.create(createRequest);
  }

  async update(id: unknown, updateRequest: unknown): Promise<TransformationPolicy> {
    const validatedId = this.validateId(id);
    const request = this.validateUpdateRequest(updateRequest);
    const { entity, existing } = await this.buildUpdatedEntity(validatedId, request);

    assertDefaultWithoutParameters(entity.isDefault, entity.policyJSON);
    // Every path mapping that uses this policy must still provide the parameters it references.
    if (getReferencedParameters(entity.policyJSON).length > 0) {
      const dao = this.dao as TransformationPolicyDAO;
      for (const { mappingName, pathPattern } of await dao.getMappingPathPatterns(validatedId)) {
        const missing = findMissingParameters(pathPattern, entity.policyJSON);
        if (missing.length > 0) {
          throw new BadRequestError(
            `Mapping "${mappingName}" uses this policy but its path pattern does not provide the path parameters ${formatNames(missing)}`
          );
        }
      }
    }

    await this.assertUnique(entity, existing);
    await this.saveEntity(entity);
    return entity;
  }

  protected getUniqueKeys(policy: TransformationPolicy): UniqueKey[] {
    return [
      {
        field: "policyName",
        value: policy.policyName,
        normalize: normalizeName,
        storedValue: (record) => record.GSI1SK,
        label: "A policy named",
      },
    ];
  }

  protected validateUpdateRequest(updateRequest: unknown): TransformationPolicyUpdate {
    return this.validateRequest<TransformationPolicyUpdate>(validateTransformationPolicyUpdate, updateRequest);
  }

  protected validateCreateRequest(createRequest: unknown): TransformationPolicyCreate {
    return this.validateRequest<TransformationPolicyCreate>(validateTransformationPolicyCreate, createRequest);
  }
}

const formatNames = (names: string[]) => names.map((name) => `{${name}}`).join(", ");

// The default policy applies to requests without a mapping, which have no path parameters.
function assertDefaultWithoutParameters(isDefault: boolean | undefined, policyJSON: unknown): void {
  const referenced = getReferencedParameters(policyJSON);
  if (isDefault && referenced.length > 0) {
    throw new BadRequestError(
      `A default policy cannot use path parameters (${formatNames(referenced)}), because requests without a mapping have none`
    );
  }
}
