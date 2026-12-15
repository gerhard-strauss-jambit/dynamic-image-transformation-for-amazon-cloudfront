import React from 'react';
import { HelpPanel, Box, SpaceBetween } from '@cloudscape-design/components';

export const MappingHelpPanel: React.FC = () => (
  <HelpPanel header="Mappings">
    <SpaceBetween direction="vertical" size="m">
      <Box>
        <strong>What are Mappings?</strong>
        <p>
          Mappings define how incoming image requests are routed to specific origins
          and what transformations should be applied. They act as rules that connect
          path patterns to origins and transformation policies.
        </p>
      </Box>

      <Box>
        <strong>Key Features:</strong>
        <ul>
          <li><strong>Path Patterns:</strong> Match incoming requests using wildcards and regex</li>
          <li><strong>Origin Routing:</strong> Direct requests to specific image sources</li>
          <li><strong>Transformation Rules:</strong> Apply specific image processing policies</li>
        </ul>
      </Box>

      <Box>
        <strong>Important:</strong>
        <p>
          Each mapping can specify either a Host header pattern or a Path pattern, but not both.
        </p>
      </Box>

      <Box>
        <strong>Strip path pattern:</strong>
        <p>
          By default the full request path is sent to the origin. When "Strip path pattern" is enabled on a
          path mapping, the matched pattern is removed first: with /api/* a request for /api/a/b.png fetches
          /a/b.png (below the origin path, if one is set).
        </p>
      </Box>

      <Box>
        <strong>Path parameters:</strong>
        <p>
          A path pattern segment can be a regular expression that matches one whole segment of the request
          path. Its capture groups become path parameters, which the mapping's transformation policy can use,
          e.g. {'{left}+{width}'}. Example:
        </p>
        <ul>
          <li>Pattern: /auto_980/(?&lt;width&gt;[0-9]+)_(?&lt;height&gt;[0-9]+)_(?&lt;left&gt;[0-9]+)_(?&lt;top&gt;[0-9]+)/*</li>
          <li>Request: /auto_980/2400_1350_0_125/2026/04/image.jpg</li>
          <li>Parameters: width 2400, height 1350, left 0, top 125</li>
          <li>With "Strip path pattern" the origin receives /2026/04/image.jpg</li>
        </ul>
        <p>
          A request whose segment does not match the expression does not match the mapping. The mapping can only
          be saved when its pattern captures every parameter the selected policy uses.
        </p>
      </Box>

      <Box>
        <strong>Getting Started:</strong>
        <ol>
          <li>Click "Create mapping" to define a new routing rule</li>
          <li>Set path pattern to match incoming requests</li>
          <li>Select the target origin for image sources</li>
          <li>Choose transformation policies to apply</li>
        </ol>
      </Box>

    </SpaceBetween>
  </HelpPanel>
);
