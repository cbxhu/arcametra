import React from 'react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  /** Called when the user taps Reset, after the boundary state is cleared. */
  onReset?: () => void;
  /** Optional custom fallback renderer. */
  fallbackRender?: (error: Error, reset: () => void) => React.ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/**
 * Catches React render/effect errors and shows a readable message with the
 * actual error text plus a Reset button, instead of a blank white page.
 */
export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[ErrorBoundary] caught:', error, info.componentStack);
  }

  reset = () => {
    this.setState({ error: null });
    this.props.onReset?.();
  };

  render() {
    if (this.state.error) {
      if (this.props.fallbackRender) {
        return this.props.fallbackRender(this.state.error, this.reset);
      }
      return (
        <div className="status-box p-6 text-center" role="alert">
          <p className="text-red-400 font-semibold mb-2">Something went wrong while rendering.</p>
          <pre className="error-text whitespace-pre-wrap break-all text-left max-h-48 overflow-auto">
            {String(this.state.error.message ?? this.state.error)}
          </pre>
          <button type="button" className="btn btn-sm mt-3" onClick={this.reset}>
            Reset
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
