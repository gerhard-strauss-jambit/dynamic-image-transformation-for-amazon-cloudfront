// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { BadRequestError } from "../../common";
import { DBEntityType } from "../../interfaces";
import { MappingService } from "../../services/mapping-service";
import { TransformationPolicyService } from "../../services";
import {
  mockDynamoDBCommands,
  mockPathMappingCreateRequest,
  mockPathMappingDDB,
  mockSecretsManagerCommands,
  mockTransformationPolicyDDB,
  mockUUIDV4,
} from "../mocks";

const CROP_PATTERN = "/auto_980/(?<width>[0-9]+)_(?<height>[0-9]+)_(?<left>[0-9]+)_(?<top>[0-9]+)/*";
const CROP_POLICY = {
  transformations: [
    { transformation: "extract", value: ["{left}", "{top}", "{left}+{width}", "{top}+{height}"] },
    { transformation: "resize", value: { width: 980 } },
  ],
};

describe("path parameters: mapping ↔ policy consistency", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.PAGINATION_TOKEN_SECRET_ARN = "arn:aws:secretsmanager:us-east-1:123456789012:secret:test";
    mockSecretsManagerCommands.get.mockResolvedValue({ SecretString: "test-secret" });
    mockDynamoDBCommands.query.mockResolvedValue({ Items: [] });
    mockDynamoDBCommands.put.mockResolvedValue({});
  });

  describe("MappingService", () => {
    let service: MappingService;
    beforeEach(() => {
      service = new MappingService("test-table");
      service.loadPolicyJSON = jest.fn().mockResolvedValue(CROP_POLICY);
      // origin and policy existence checks
      mockDynamoDBCommands.get.mockResolvedValue({ Item: { PK: mockUUIDV4, GSI1PK: DBEntityType.ORIGIN } });
    });

    it("rejects a mapping whose pattern does not provide the policy's parameters", async () => {
      const create = service.create({ ...mockPathMappingCreateRequest, pathPattern: "/auto_980/(?<width>[0-9]+)/*" });
      await expect(create).rejects.toThrow(BadRequestError);
      await expect(create).rejects.toThrow("{left}, {top}, {height}");
      expect(mockDynamoDBCommands.put).not.toHaveBeenCalled();
    });

    it("rejects a host header mapping with a parameterised policy", async () => {
      const create = service.create({
        mappingName: "host",
        hostHeaderPattern: "img.example.com",
        originId: mockUUIDV4,
        policyId: mockUUIDV4,
      });
      await expect(create).rejects.toThrow("can only be used with a path pattern");
    });

    it("rejects an update that switches to a policy the pattern cannot satisfy", async () => {
      mockDynamoDBCommands.get.mockResolvedValueOnce({ Item: mockPathMappingDDB });
      await expect(service.update(mockUUIDV4, { policyId: mockUUIDV4 })).rejects.toThrow(BadRequestError);
      expect(mockDynamoDBCommands.put).not.toHaveBeenCalled();
    });

    it("checks the policy of the mapping", async () => {
      await expect(service.create({ ...mockPathMappingCreateRequest, pathPattern: "/api/*" })).rejects.toThrow();
      expect(service.loadPolicyJSON).toHaveBeenCalledWith(mockUUIDV4);
    });
  });

  describe("TransformationPolicyService", () => {
    let service: TransformationPolicyService;
    beforeEach(() => {
      service = new TransformationPolicyService("test-table");
      mockDynamoDBCommands.get.mockResolvedValue({ Item: mockTransformationPolicyDDB });
    });

    const usedBy = (pathPattern: string) =>
      mockDynamoDBCommands.query.mockImplementation(async (input: any) =>
        input.IndexName === "GSI3"
          ? { Items: [{ ...mockPathMappingDDB, GSI1SK: pathPattern }] }
          : { Items: [] }
      );

    it("accepts a policy update that the using mappings satisfy", async () => {
      usedBy(CROP_PATTERN);
      await expect(service.update(mockUUIDV4, { policyJSON: CROP_POLICY })).resolves.toBeDefined();
      expect(mockDynamoDBCommands.put).toHaveBeenCalled();
    });

    it("rejects a policy update that a using mapping cannot satisfy", async () => {
      usedBy("/api/images/*");
      const update = service.update(mockUUIDV4, { policyJSON: CROP_POLICY });
      await expect(update).rejects.toThrow(BadRequestError);
      await expect(update).rejects.toThrow('Mapping "API Images Mapping" uses this policy');
      expect(mockDynamoDBCommands.put).not.toHaveBeenCalled();
    });

    it("rejects a default policy with path parameters", async () => {
      await expect(
        service.create({ policyName: "crop", policyJSON: CROP_POLICY, isDefault: true })
      ).rejects.toThrow("A default policy cannot use path parameters");
    });
  });
});
