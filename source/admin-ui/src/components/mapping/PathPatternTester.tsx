import React, { useEffect, useState } from 'react';
import { Box, FormField, Input, KeyValuePairs, SpaceBetween, StatusIndicator } from '@cloudscape-design/components';
import { getParameterNames, hasRegexSegments, matchPathPattern, stripMatchedSegments } from '@data-models';

interface PathPatternTesterProps {
  pathPattern: string;
  stripPathPattern: boolean;
}

// Builds an example request path from the pattern so the tester starts with something meaningful.
const examplePath = (pattern: string): string =>
  pattern
    .split('/')
    .map(segment => (segment === '*' ? 'image.jpg' : /^[a-zA-Z0-9._-]*$/.test(segment) ? segment : ''))
    .join('/');

/**
 * Live preview of a path pattern: shows whether an example request path matches, the path parameters its regex
 * segments capture, and the path the origin receives. Uses the same matcher as the image service.
 */
export const PathPatternTester: React.FC<PathPatternTesterProps> = ({ pathPattern, stripPathPattern }) => {
  const [requestPath, setRequestPath] = useState('');
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (!touched) setRequestPath(examplePath(pathPattern));
  }, [pathPattern, touched]);

  if (!pathPattern.trim()) return null;

  const match = requestPath ? matchPathPattern(pathPattern, requestPath) : null;
  const named = getParameterNames(pathPattern).filter(name => !/^[0-9]$/.test(name));
  const shown = match ? Object.entries(match.params).filter(([name]) => named.length === 0 || named.includes(name)) : [];
  const originPath = match && stripPathPattern ? stripMatchedSegments(pathPattern, requestPath) : requestPath;

  return (
    <FormField
      label="Test the pattern"
      description="Enter a request path to see whether it matches, which path parameters are captured and which path the origin receives."
      controlId="mapping-path-pattern-test"
    >
      <SpaceBetween size="xs">
        <Input
          value={requestPath}
          onChange={({ detail }) => {
            setTouched(true);
            setRequestPath(detail.value);
          }}
          placeholder="/auto_980/2400_1350_0_125/2026/04/14/image.jpg"
          ariaLabel="Example request path"
        />
        {requestPath &&
          (match ? (
            <SpaceBetween size="xs">
              <StatusIndicator type="success">Matches</StatusIndicator>
              {hasRegexSegments(pathPattern) && (
                <KeyValuePairs
                  columns={4}
                  items={shown.map(([name, value]) => ({ label: `{${name}}`, value: value || '(empty)' }))}
                />
              )}
              <Box variant="small">
                Origin receives: <Box variant="code">{originPath}</Box>
                {stripPathPattern ? '' : ' (pattern not stripped)'}
              </Box>
            </SpaceBetween>
          ) : (
            <StatusIndicator type="warning">
              Does not match this mapping (another mapping or 404)
            </StatusIndicator>
          ))}
      </SpaceBetween>
    </FormField>
  );
};
