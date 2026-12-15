import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { BrowserRouter } from 'react-router';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import CreateMapping from '../../pages/CreateMapping';
import { MappingProvider } from '../../contexts/MappingContext';
import { OriginProvider } from '../../contexts/OriginContext';
import { TransformationPolicyProvider } from '../../contexts/TransformationPolicyContext';
import { TransformationPolicyService } from '../../services/transformationPolicyService';
import { MappingService } from '../../services/mappingService';

vi.mock('../../services/mappingService');
vi.mock('../../services/originService');
vi.mock('../../services/transformationPolicyService');
const mockParams: { id?: string } = {};
vi.mock('react-router', async () => {
  const actual = await vi.importActual('react-router');
  return { ...actual, useNavigate: () => vi.fn(), useParams: () => mockParams };
});

const CROP_PATTERN = '/auto_980/(?<width>[0-9]+)_(?<height>[0-9]+)_(?<left>[0-9]+)_(?<top>[0-9]+)/*';
const CROP_POLICY = {
  policyId: '11111111-1111-4111-8111-111111111111',
  policyName: 'Crop policy',
  isDefault: false,
  createdAt: '2026-01-01T00:00:00.000Z',
  policyJSON: {
    transformations: [
      { transformation: 'extract', value: ['{left}', '{top}', '{left}+{width}', '{top}+{height}'] },
      { transformation: 'resize', value: { width: 980 } }
    ]
  }
};

const renderForm = () =>
  render(
    <BrowserRouter>
      <OriginProvider>
        <TransformationPolicyProvider>
          <MappingProvider>
            <CreateMapping />
          </MappingProvider>
        </TransformationPolicyProvider>
      </OriginProvider>
    </BrowserRouter>
  );

// Opens the form in edit mode for a mapping that already uses the crop policy.
const editMappingWithPattern = (pathPattern: string) => {
  mockParams.id = '22222222-2222-4222-8222-222222222222';
  vi.mocked(MappingService.getMapping).mockResolvedValue({
    success: true,
    data: {
      mappingId: mockParams.id,
      mappingName: 'Crop',
      pathPattern,
      originId: '33333333-3333-4333-8333-333333333333',
      policyId: CROP_POLICY.policyId,
      createdAt: '2026-01-01T00:00:00.000Z'
    } as any
  });
  renderForm();
};

describe('CreateMapping path parameters', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete mockParams.id;
    vi.mocked(TransformationPolicyService.list).mockResolvedValue({
      success: true,
      data: { items: [CROP_POLICY as any] }
    });
  });

  it('shows the captured parameters and the origin path for an example request', async () => {
    renderForm();
    fireEvent.change(screen.getByLabelText('Path pattern'), { target: { value: CROP_PATTERN } });
    fireEvent.click(screen.getByRole('checkbox', { name: /strip path pattern/i }));

    const tester = screen.getByLabelText('Example request path');
    fireEvent.change(tester, { target: { value: '/auto_980/2400_1350_0_125/2026/04/a.jpg' } });

    expect(screen.getByText('Matches')).toBeInTheDocument();
    expect(screen.getByText('{width}')).toBeInTheDocument();
    expect(screen.getByText('2400')).toBeInTheDocument();
    expect(screen.getByText('125')).toBeInTheDocument();
    expect(screen.getByText('/2026/04/a.jpg')).toBeInTheDocument();
  });

  it('reports a request path the regex segment does not match', () => {
    renderForm();
    fireEvent.change(screen.getByLabelText('Path pattern'), { target: { value: CROP_PATTERN } });
    fireEvent.change(screen.getByLabelText('Example request path'), { target: { value: '/auto_980/abc/a.jpg' } });

    expect(screen.getByText(/Does not match this mapping/)).toBeInTheDocument();
  });

  it('blocks a policy whose parameters the pattern does not capture', async () => {
    editMappingWithPattern('/auto_980/(?<width>[0-9]+)/*');

    expect(await screen.findByText(/does not capture/)).toHaveTextContent('{left}, {top}, {height}');
    expect(screen.getByRole('button', { name: /update mapping/i })).toBeDisabled();
  });

  it('confirms a policy whose parameters the pattern captures', async () => {
    editMappingWithPattern(CROP_PATTERN);

    expect(await screen.findByText(/all captured by the path pattern/)).toBeInTheDocument();
  });
});
