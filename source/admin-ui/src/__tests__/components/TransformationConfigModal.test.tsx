import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '../test-utils';
import { TransformationConfigModal } from '../../components/transformationPolicy/TransformationConfigModal';
import { TransformationOption } from '../../types/interfaces';

const mockOnDismiss = vi.fn();
const mockOnBack = vi.fn();
const mockOnAdd = vi.fn();

describe('TransformationConfigModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should render modal and handle form submission', async () => {
    const user = userEvent.setup();
    const transformation: TransformationOption = {
      id: 'quality',
      title: 'Quality',
      description: 'Adjust image quality'
    };

    render(
      <TransformationConfigModal
        visible={true}
        onDismiss={mockOnDismiss}
        onBack={mockOnBack}
        onAdd={mockOnAdd}
        transformation={transformation}
      />
    );
    
    // Test modal structure
    expect(screen.getByText('Configure Quality')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add to Policy' })).toBeInTheDocument();
    
    // Test form elements
    expect(screen.getByText('Quality Level')).toBeInTheDocument();
    const qualityInput = screen.getByRole('spinbutton');
    expect(qualityInput).toBeInTheDocument();
    
    // Test form interaction
    await user.type(qualityInput, '80');
    await user.click(screen.getByRole('button', { name: 'Add to Policy' }));
    
    expect(mockOnAdd).toHaveBeenCalled();
  });

  it('should handle form validation errors', async () => {
    const user = userEvent.setup();
    const transformation: TransformationOption = {
      id: 'quality',
      title: 'Quality',
      description: 'Adjust image quality'
    };

    render(
      <TransformationConfigModal
        visible={true}
        onDismiss={mockOnDismiss}
        onBack={mockOnBack}
        onAdd={mockOnAdd}
        transformation={transformation}
      />
    );
    
    const qualityInput = screen.getByRole('spinbutton');
    await user.type(qualityInput, '9999');
    await user.click(screen.getByRole('button', { name: 'Add to Policy' }));
    expect(mockOnAdd).not.toHaveBeenCalled();
  });


  describe('path parameter expressions', () => {
    const extract: TransformationOption = { id: 'extract', title: 'Extract', description: 'Crop' };

    const renderExtract = (editingTransformation?: any) =>
      render(
        <TransformationConfigModal
          visible={true}
          onDismiss={mockOnDismiss}
          onBack={mockOnBack}
          onAdd={mockOnAdd}
          transformation={extract}
          editingTransformation={editingTransformation}
        />
      );

    const setField = async (user: ReturnType<typeof userEvent.setup>, label: string, value: string) => {
      const input = screen.getByLabelText(label);
      await user.clear(input);
      await user.type(input, value.replace(/[{[]/g, c => c + c));
    };

    it('stores extract with expressions as [left, top, right, bottom]', async () => {
      const user = userEvent.setup();
      renderExtract();

      await setField(user, 'Extract left', '{left}');
      await setField(user, 'Extract top', '{top}');
      await setField(user, 'Extract width', '{width}');
      await setField(user, 'Extract height', '{height}');
      await user.click(screen.getByRole('button', { name: 'Add to Policy' }));

      expect(mockOnAdd).toHaveBeenCalledWith({
        transformation: 'extract',
        value: ['{left}', '{top}', '{left}+{width}', '{top}+{height}']
      });
    });

    it('stores numeric extract as right/bottom', async () => {
      const user = userEvent.setup();
      renderExtract();

      await setField(user, 'Extract left', '10');
      await setField(user, 'Extract top', '20');
      await setField(user, 'Extract width', '100');
      await setField(user, 'Extract height', '50');
      await user.click(screen.getByRole('button', { name: 'Add to Policy' }));

      expect(mockOnAdd).toHaveBeenCalledWith({ transformation: 'extract', value: [10, 20, 110, 70] });
    });

    it('shows width and height when editing a stored extract', () => {
      renderExtract({ transformation: 'extract', value: ['{left}', '{top}', '{left}+{width}', '{top}+{height}'] });

      expect(screen.getByLabelText('Extract width')).toHaveValue('{width}');
      expect(screen.getByLabelText('Extract height')).toHaveValue('{height}');
    });

    it('rejects an invalid expression', async () => {
      const user = userEvent.setup();
      renderExtract();

      await setField(user, 'Extract left', '{left}+');
      await user.click(screen.getByRole('button', { name: 'Add to Policy' }));

      expect(mockOnAdd).not.toHaveBeenCalled();
      expect(screen.getByText(/Unexpected end of expression/)).toBeInTheDocument();
    });

    it('accepts any value through the JSON editor', async () => {
      const user = userEvent.setup();
      renderExtract();

      await user.click(screen.getByRole('checkbox', { name: /Edit value as JSON/ }));
      const editor = screen.getByLabelText('Transformation value JSON');
      await user.clear(editor);
      await user.type(editor, '[[0, "{{top}", 100, "{{top}+50"]');
      await user.click(screen.getByRole('button', { name: 'Add to Policy' }));

      expect(mockOnAdd).toHaveBeenCalledWith({ transformation: 'extract', value: [0, '{top}', 100, '{top}+50'] });
    });
  });
});
