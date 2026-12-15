import React, { useEffect, useState } from 'react';
import { Box, Container, Header, Link, SpaceBetween, StatusIndicator, Table } from '@cloudscape-design/components';
import { Mapping, findMissingParameters, getReferencedParameters } from '@data-models';
import { MappingService } from '../../services/mappingService';
import { ROUTES } from '../../constants/routes';

interface PolicyPathParametersProps {
  policyId: string;
  policyJSON: unknown;
}

const MAX_PAGES = 20;

const loadAllMappings = async (): Promise<Mapping[]> => {
  const mappings: Mapping[] = [];
  let nextToken: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const result = await MappingService.getMappings({ nextToken });
    if (!result.success) throw new Error(result.error || 'Failed to load mappings');
    mappings.push(...(result.data?.mappings ?? []));
    nextToken = result.data?.nextToken;
    if (!nextToken) break;
  }
  return mappings;
};

const formatNames = (names: string[]) => names.map(name => `{${name}}`).join(', ');

/**
 * Shows the path parameters a policy uses and whether each mapping that uses the policy captures them,
 * so the policy and mapping dialogs can be checked against each other.
 */
export const PolicyPathParameters: React.FC<PolicyPathParametersProps> = ({ policyId, policyJSON }) => {
  const parameters = getReferencedParameters(policyJSON);
  const [mappings, setMappings] = useState<Mapping[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadAllMappings()
      .then(all => !cancelled && setMappings(all.filter(mapping => mapping.policyId === policyId)))
      .catch(err => !cancelled && setError(err instanceof Error ? err.message : 'Failed to load mappings'));
    return () => {
      cancelled = true;
    };
  }, [policyId]);

  return (
    <Container
      header={
        <Header
          variant="h2"
          description="Values from the request path that this policy's expressions use, and the mappings that apply it"
        >
          Path parameters
        </Header>
      }
    >
      <SpaceBetween size="m">
        <Box>
          {parameters.length > 0 ? (
            <>Uses: <Box variant="code">{formatNames(parameters)}</Box></>
          ) : (
            'This policy uses no path parameters.'
          )}
        </Box>
        {error && <StatusIndicator type="error">{error}</StatusIndicator>}
        {!error && (
          <Table
            variant="embedded"
            loading={mappings === null}
            loadingText="Loading mappings"
            items={mappings ?? []}
            empty={<Box color="text-body-secondary">No mapping uses this policy.</Box>}
            columnDefinitions={[
              {
                id: 'name',
                header: 'Mapping',
                cell: mapping => <Link href={`${ROUTES.MAPPINGS}/${mapping.mappingId}`}>{mapping.mappingName}</Link>
              },
              {
                id: 'pattern',
                header: 'Pattern',
                cell: mapping => mapping.pathPattern || mapping.hostHeaderPattern || '-'
              },
              {
                id: 'status',
                header: 'Path parameters',
                cell: mapping => {
                  const missing = findMissingParameters(mapping.pathPattern, policyJSON);
                  if (parameters.length === 0) return '-';
                  return missing.length === 0 ? (
                    <StatusIndicator type="success">All captured</StatusIndicator>
                  ) : (
                    <StatusIndicator type="warning">Missing {formatNames(missing)}</StatusIndicator>
                  );
                }
              }
            ]}
          />
        )}
      </SpaceBetween>
    </Container>
  );
};
