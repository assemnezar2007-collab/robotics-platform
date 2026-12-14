import {
  cloneElement,
  isValidElement,
  useId,
  type ReactElement,
  type ReactNode,
} from 'react';
import { cn } from '../../lib/cn';
import { Label } from './Label';

export interface FormFieldRenderProps {
  id: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
}

interface FieldChildProps {
  id?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean | 'true' | 'false' | 'grammar' | 'spelling';
  error?: boolean;
}

export interface FormFieldProps {
  id?: string;
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  children: ReactNode | ((fieldProps: FormFieldRenderProps) => ReactNode);
}

export function FormField({
  id,
  label,
  hint,
  error,
  required = false,
  disabled = false,
  className,
  children,
}: FormFieldProps) {
  const generatedId = useId();
  const childId = isValidElement<FieldChildProps>(children)
    ? children.props.id
    : undefined;
  const fieldId = id ?? childId ?? `field-${generatedId}`;
  const hintId = hint ? `${fieldId}-hint` : undefined;
  const errorId = error ? `${fieldId}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;
  const hasError = Boolean(error);

  const renderControl = () => {
    if (typeof children === 'function') {
      return children({
        id: fieldId,
        'aria-describedby': describedBy,
        'aria-invalid': hasError || undefined,
      });
    }

    if (isValidElement<FieldChildProps>(children)) {
      const existingDescribedBy = children.props['aria-describedby'];
      const mergedDescribedBy =
        [existingDescribedBy, describedBy].filter(Boolean).join(' ') || undefined;

      return cloneElement(children as ReactElement<FieldChildProps>, {
        id: fieldId,
        'aria-describedby': mergedDescribedBy,
        'aria-invalid': hasError ? true : children.props['aria-invalid'],
      });
    }

    return children;
  };

  return (
    <div className={cn('flex flex-col gap-1.5 text-start', className)}>
      <Label htmlFor={fieldId} required={required} disabled={disabled}>
        {label}
      </Label>
      {renderControl()}
      {hint && (
        <p id={hintId} className="text-xs text-ink-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} role="alert" className="text-xs font-medium text-danger-700">
          {error}
        </p>
      )}
    </div>
  );
}
