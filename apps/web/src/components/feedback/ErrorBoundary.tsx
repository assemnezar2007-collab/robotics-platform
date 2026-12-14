import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { i18n } from '../../i18n';
import { Button } from '../ui/Button';

export interface ErrorBoundaryProps {
  children: ReactNode;
  fallback?: ReactNode;
  onError?: (error: Error, info: ErrorInfo) => void;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public override state: ErrorBoundaryState = {
    hasError: false,
  };

  public static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  public override componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    this.props.onError?.(error, errorInfo);
  }

  private handleReset = (): void => {
    this.setState({ hasError: false });
    this.props.onReset?.();
  };

  public override render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    if (this.props.fallback) {
      return this.props.fallback;
    }

    const title = i18n.t('errors:boundary.title');
    const description = i18n.t('errors:boundary.description');
    const retryAction = i18n.t('errors:boundary.retryAction');

    return (
      <div
        role="alert"
        className="flex min-h-[240px] flex-col items-center justify-center rounded-2xl border border-danger-200 bg-danger-50/70 p-8 text-center"
      >
        <div
          aria-hidden="true"
          className="mb-4 inline-flex h-12 w-12 items-center justify-center rounded-xl bg-danger-50 text-danger-600 border border-danger-200"
        >
          <AlertTriangle className="h-6 w-6" />
        </div>
        <h2 className="text-lg font-bold text-ink">{title}</h2>
        <p className="mt-2 max-w-md text-sm text-ink-secondary leading-relaxed">
          {description}
        </p>
        <div className="mt-5">
          <Button
            variant="outline"
            onClick={this.handleReset}
            startIcon={<RotateCcw className="h-4 w-4" />}
          >
            {retryAction}
          </Button>
        </div>
      </div>
    );
  }
}
