import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router';
import {
  ContentLayout,
  Header,
  SpaceBetween,
  Button,
  Form,
  FormField,
  Input,
  Textarea,
  Select,
  Alert,
  Checkbox,
  Container
} from '@cloudscape-design/components';
import { MappingProvider, useMappingContext } from '../contexts/MappingContext';
import { OriginProvider, useOriginContext } from '../contexts/OriginContext';
import { TransformationPolicyProvider, useTransformationPolicyContext } from '../contexts/TransformationPolicyContext';
import { PropagationDisclaimer } from '../components/common/PropagationDisclaimer';
import { PageLayout } from '../components/layout/PageLayout';
import { MappingHelpPanel } from '../components/help/MappingHelpPanel';
import { useFlashMessages } from '../hooks/useFlashMessages';
import { MappingService } from '../services/mappingService';
import { ROUTES } from '../constants/routes';
import { MappingCreate, findMissingParameters, getReferencedParameters } from '@data-models';
import { PathPatternTester } from '../components/mapping/PathPatternTester';
import { validateMappingCreateData, validateMappingUpdateData } from '../utils/validation';

const CreateMappingContent: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const isEditing = !!id;
  const { createMapping, updateMapping } = useMappingContext();
  const { allOrigins, fetchAllOrigins } = useOriginContext();
  const { allPolicies, fetchAllPolicies } = useTransformationPolicyContext();
  const { clearMessages } = useFlashMessages();

  const [formData, setFormData] = useState<MappingCreate>({
    mappingName: '',
    description: '',
    hostHeaderPattern: '',
    pathPattern: '',
    originId: '',
    policyId: '',
    stripPathPattern: false
  });
  
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showValidation, setShowValidation] = useState(false);
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});
  const [loadingMapping, setLoadingMapping] = useState(isEditing);

  // Load all origins and policies for the dropdowns
  useEffect(() => {
    fetchAllOrigins();
    fetchAllPolicies();
  }, []);

  // Load existing mapping data when editing
  useEffect(() => {
    if (!isEditing || !id) return;
    
    const loadMapping = async () => {
      try {
        setLoadingMapping(true);
        const result = await MappingService.getMapping(id);
        if (result.data) {
          setFormData({
            mappingName: result.data.mappingName,
            description: result.data.description,
            hostHeaderPattern: result.data.hostHeaderPattern || '',
            pathPattern: result.data.pathPattern || '',
            originId: result.data.originId,
            policyId: result.data.policyId || '',
            stripPathPattern: result.data.stripPathPattern === true
          });
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load mapping');
      } finally {
        setLoadingMapping(false);
      }
    };

    loadMapping();
  }, [isEditing, id]);

  const originOptions = allOrigins.map(origin => ({
    label: `${origin.originName} (${origin.originDomain})`,
    value: origin.originId
  }));

  const policyOptions = [
    { label: 'None', value: '' },
    ...allPolicies.map(policy => ({
      label: policy.policyName,
      value: policy.policyId
    }))
  ];

  // Stripping only applies to path mappings; the checkbox value is ignored without a path pattern.
  const hasPathPattern = !!formData.pathPattern?.trim();
  const stripPathPattern = hasPathPattern && formData.stripPathPattern === true;

  // The selected policy's path parameter expressions need values the path pattern captures.
  const selectedPolicy = allPolicies.find(policy => policy.policyId === formData.policyId);
  const policyParameters = selectedPolicy ? getReferencedParameters(selectedPolicy.policyJSON) : [];
  const missingParameters = selectedPolicy
    ? findMissingParameters(hasPathPattern ? formData.pathPattern?.trim() : undefined, selectedPolicy.policyJSON)
    : [];
  const formatNames = (names: string[]) => names.map(name => `{${name}}`).join(', ');
  const policyParameterError = missingParameters.length === 0
    ? undefined
    : hasPathPattern
      ? `This policy uses the path parameters ${formatNames(missingParameters)}, which the path pattern does not capture.`
      : `This policy uses the path parameters ${formatNames(missingParameters)}; it needs a path pattern that captures them.`;

  const handleSubmit = async () => {
    setShowValidation(true);
    setValidationErrors({});

    if (policyParameterError) {
      setValidationErrors({ policyId: policyParameterError });
      return;
    }

    // Check that at least one pattern field is provided
    if (!formData.hostHeaderPattern?.trim() && !formData.pathPattern?.trim()) {
      setValidationErrors({
        hostHeaderPattern: 'Either host header pattern or path pattern must be provided',
      });
      return;
    }
    
    // Clean form data for validation (convert empty strings to undefined)
    const cleanedFormData = {
      ...formData,
      hostHeaderPattern: formData.hostHeaderPattern?.trim() || undefined,
      pathPattern: formData.pathPattern?.trim() || undefined,
      policyId: formData.policyId?.trim() || undefined,
      stripPathPattern: stripPathPattern || undefined
    };
    
    // Use data-models validation
    const validation = isEditing 
      ? validateMappingUpdateData(cleanedFormData)
      : validateMappingCreateData(cleanedFormData);
    
    if (!validation.isValid) {
      setValidationErrors(validation.errors);
      return;
    }
    
    setLoading(true);
    setError(null);

    try {
      // Helper: null (delete) in edit mode, undefined (omit) in create mode
      const optionalField = (value: string | undefined) =>
        isEditing ? (value?.trim() || null) : (value?.trim() || undefined);
      const optionalId = (value: string | undefined) =>
        isEditing ? (value || null) : (value || undefined);

      // Convert MappingFormData to MappingCreate/MappingUpdate
      const apiData = {
        mappingName: formData.mappingName.trim(),
        description: optionalField(formData.description),
        hostHeaderPattern: optionalField(formData.hostHeaderPattern),
        pathPattern: optionalField(formData.pathPattern),
        originId: formData.originId,
        policyId: optionalId(formData.policyId),
        // true when enabled; otherwise removed (edit) or omitted (create)
        stripPathPattern: stripPathPattern ? true : isEditing ? null : undefined
      };

      const result = isEditing && id
        ? await updateMapping(id, apiData)
        : await createMapping(apiData);

      if (result.success) {
        navigate(ROUTES.MAPPINGS, {
          state: {
            message: `Successfully ${isEditing ? 'updated' : 'created'} mapping "${formData.mappingName}"`,
            type: 'success',
            timestamp: Date.now()
          }
        });
      } else {
        setError(result.error || `Failed to ${isEditing ? 'update' : 'create'} mapping`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to ${isEditing ? 'update' : 'create'} mapping`);
    } finally {
      setLoading(false);
    }
  };

  const handleCancel = () => {
    clearMessages();
    navigate(ROUTES.MAPPINGS);
  };

  const validateField = (field: keyof MappingCreate, value: string) => {
    // Don't validate empty pattern fields on blur - they're optional as long as the other is filled
    if ((field === 'hostHeaderPattern' || field === 'pathPattern') && !value.trim()) {
      // Clear any existing error for this field
      setValidationErrors(prev => {
        const newErrors = { ...prev };
        delete newErrors[field];
        return newErrors;
      });
      return;
    }
    
    const testData = { ...formData, [field]: value };
    const validation = isEditing 
      ? validateMappingUpdateData(testData)
      : validateMappingCreateData(testData);
    
    if (!validation.isValid && validation.errors[field]) {
      setValidationErrors(prev => ({ ...prev, [field]: validation.errors[field] }));
    } else {
      setValidationErrors(prev => {
        const newErrors = { ...prev };
        delete newErrors[field];
        return newErrors;
      });
    }
  };

  const updateFormData = (field: keyof MappingCreate, value: string) => {
    setFormData(prev => ({ ...prev, [field]: value }));
    
    // Clear validation error for this field when user starts typing
    if (validationErrors[field]) {
      setValidationErrors(prev => {
        const newErrors = { ...prev };
        delete newErrors[field];
        return newErrors;
      });
    }
    
    // Handle mutual exclusion validation for pattern fields
    if (field === 'hostHeaderPattern' || field === 'pathPattern') {
      const otherField = field === 'hostHeaderPattern' ? 'pathPattern' : 'hostHeaderPattern';
      const otherValue = field === 'hostHeaderPattern' ? formData.pathPattern : formData.hostHeaderPattern;
      
      // If both fields will have values, show error
      if (value.trim() && otherValue?.trim()) {
        setError('Only one pattern is allowed. Please use either Host Header Pattern OR Path Pattern, not both.');
      } else {
        setError(null);
        // Clear error on the other field if this field now has a value
        if (value.trim()) {
          setValidationErrors(prev => {
            const newErrors = { ...prev };
            delete newErrors[otherField];
            return newErrors;
          });
        }
      }
    }
  };

  const breadcrumbs = [
    { text: 'Home', href: '/' },
    { text: 'Mappings', href: '/mappings' },
    { text: isEditing ? 'Edit mapping' : 'Create mapping' }
  ];

  return (
    <PageLayout
      activeHref={ROUTES.MAPPINGS}
      breadcrumbs={breadcrumbs}
      helpPanel={<MappingHelpPanel />}
    >
      <ContentLayout
        header={
          <Header variant="h1">
            {isEditing ? 'Edit mapping' : 'Create mapping'}
          </Header>
        }
      >
        <SpaceBetween size="l">
          {error && (
            <Alert 
              type="error" 
              statusIconAriaLabel="Error"
              dismissible
              onDismiss={() => setError(null)}
            >
              {error}
            </Alert>
          )}

          <Container>
            <SpaceBetween size="l">
              <PropagationDisclaimer />
              <Form
              actions={
                <SpaceBetween direction="horizontal" size="xs">
                  <Button variant="link" type="button" onClick={handleCancel}>
                    Cancel
                  </Button>
                  <Button 
                    variant="primary" 
                    onClick={handleSubmit}
                    loading={loading}
                    disabled={!formData.mappingName || !formData.originId || loadingMapping || !!policyParameterError}
                  >
                    {isEditing ? 'Update mapping' : 'Create mapping'}
                  </Button>
                </SpaceBetween>
              }
              >
                <SpaceBetween size="l">
                  <FormField
                    label="Name"
                    description="A unique name for this mapping"
                    errorText={validationErrors.mappingName || (showValidation && !formData.mappingName ? "Name is required" : undefined)}
                    controlId="mapping-name"
                  >
                    <Input
                      value={formData.mappingName}
                      onChange={({ detail }) => updateFormData('mappingName', detail.value)}
                      onBlur={() => validateField('mappingName', formData.mappingName)}
                      placeholder="Enter mapping name"
                    />
                  </FormField>

                  <FormField
                    label="Description (optional)"
                    description="Optional description for this mapping"
                    errorText={validationErrors.description}
                    controlId="mapping-description"
                  >
                    <Textarea
                      value={formData.description}
                      onChange={({ detail }) => updateFormData('description', detail.value)}
                      onBlur={() => validateField('description', formData.description)}
                      placeholder="Enter mapping description"
                      rows={3}
                    />
                  </FormField>

                  <FormField
                    label="Origin"
                    description="Select the origin server for this mapping"
                    errorText={validationErrors.originId || (showValidation && !formData.originId ? "Origin is required" : undefined)}
                    controlId="mapping-origin"
                  >
                    <Select
                      selectedOption={originOptions.find(opt => opt.value === formData.originId) || null}
                      onChange={({ detail }) => updateFormData('originId', detail.selectedOption?.value || '')}
                      options={originOptions}
                      placeholder="Choose an origin"
                      empty="No origins available"
                      filteringType="auto"
                    />
                  </FormField>

                  <FormField
                    label="Host header pattern"
                    description="Pattern to match against the Host header"
                    controlId="mapping-host-pattern"
                    errorText={validationErrors.hostHeaderPattern}
                  >
                    <Input
                      value={formData.hostHeaderPattern}
                      onChange={({ detail }) => updateFormData('hostHeaderPattern', detail.value)}
                      onBlur={() => validateField('hostHeaderPattern', formData.hostHeaderPattern)}
                      placeholder="e.g., *.example.com"
                    />
                  </FormField>

                  <FormField
                    label="Path pattern"
                    description="Pattern to match against the request path"
                    constraintText={'Segments: literal text, * as the last segment, or a regular expression that matches one whole segment and captures path parameters for the policy, e.g. /auto_980/(?<width>[0-9]+)_(?<height>[0-9]+)/*'}
                    controlId="mapping-path-pattern"
                    errorText={validationErrors.pathPattern}
                  >
                    <Input
                      value={formData.pathPattern}
                      onChange={({ detail }) => updateFormData('pathPattern', detail.value)}
                      onBlur={() => validateField('pathPattern', formData.pathPattern)}
                      placeholder="e.g., /api/*"
                    />
                  </FormField>

                  <FormField
                    controlId="mapping-strip-path-pattern"
                    description="Remove the matched path pattern from the request path sent to the origin, e.g. with /api/* a request for /api/a.png fetches /a.png from the origin (below its origin path). Only available for path patterns."
                  >
                    <Checkbox
                      checked={stripPathPattern}
                      disabled={!hasPathPattern}
                      onChange={({ detail }) => setFormData(prev => ({ ...prev, stripPathPattern: detail.checked }))}
                    >
                      Strip path pattern from origin request
                    </Checkbox>
                  </FormField>

                  {hasPathPattern && !validationErrors.pathPattern && (
                    <PathPatternTester
                      pathPattern={formData.pathPattern?.trim() ?? ''}
                      stripPathPattern={stripPathPattern}
                    />
                  )}

                  <FormField
                    label="Transformation Policy (optional)"
                    description="Optional transformation policy to apply to this mapping"
                    controlId="mapping-policy"
                    errorText={validationErrors.policyId || policyParameterError}
                    constraintText={
                      policyParameters.length > 0 && !policyParameterError
                        ? `Uses the path parameters ${formatNames(policyParameters)}, all captured by the path pattern.`
                        : undefined
                    }
                  >
                    <Select
                      selectedOption={policyOptions.find(opt => opt.value === formData.policyId) || null}
                      onChange={({ detail }) => updateFormData('policyId', detail.selectedOption?.value || '')}
                      options={policyOptions}
                      placeholder="Choose a policy"
                      filteringType="auto"
                    />
                  </FormField>
                </SpaceBetween>
              </Form>
            </SpaceBetween>
          </Container>
        </SpaceBetween>
      </ContentLayout>
    </PageLayout>
  );
};

const CreateMapping: React.FC = () => {
  return (
    <OriginProvider>
      <TransformationPolicyProvider>
        <MappingProvider>
          <CreateMappingContent />
        </MappingProvider>
      </TransformationPolicyProvider>
    </OriginProvider>
  );
};

export default CreateMapping;
