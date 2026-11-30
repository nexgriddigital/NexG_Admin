import React from 'react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

function formatBoundaryMessage(rawMessage: string): string {
  try {
    const parsed = JSON.parse(rawMessage) as {
      error?: string;
      operationType?: string;
      path?: string;
    };
    if (parsed && typeof parsed.error === 'string') {
      if (parsed.error.toLowerCase().includes('quota exceeded')) {
        return 'Daily Firestore free-tier quota was reached. Quota resets tomorrow, or you can review usage in the Firebase Console.';
      }
      if (parsed.error.toLowerCase().includes('permission')) {
        return 'You do not have permission to perform this action. Please confirm you are signed in with an authorized Google account.';
      }
      return parsed.error;
    }
  } catch {
    // Plain error message
  }
  return rawMessage || 'An unexpected application error occurred.';
}

export class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: formatBoundaryMessage(error?.message || ''),
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
          <div className="max-w-md w-full rounded-xl border border-red-200 bg-white p-6 text-center space-y-3">
            <h1 className="text-base font-semibold text-slate-900">
              Something went wrong
            </h1>
            <p className="text-sm text-red-700">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 transition-colors"
            >
              Reload Console
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
