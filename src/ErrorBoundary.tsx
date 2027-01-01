import React, { ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, Copy } from 'lucide-react';
import { safeCopyToClipboard } from './utils';
import { reportDiagnostic } from './diagnostics';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
  copied: boolean;
}

export class ErrorBoundary extends React.Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
    errorInfo: null,
    copied: false
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error, errorInfo: null, copied: false };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    // @ts-ignore
    this.setState({ errorInfo });
    console.error('Uncaught error:', error, errorInfo);
    // Without this the log ends with "Reload Application" and does not say what went wrong
    reportDiagnostic('ERROR', 'GLOBAL', `[APP-CRASH] ${error?.message}`, {
      stack: String(error?.stack || '').slice(0, 3000),
      componentStack: String(errorInfo?.componentStack || '').slice(0, 2000),
    });
  }

  public render() {
    if (this.state.hasError) {
      const dbgText = `Error: ${this.state.error?.message}\n\nStack Trace:\n${this.state.error?.stack}\n\nComponent Stack:\n${this.state.errorInfo?.componentStack}`;
      return (
        <div className="min-h-screen bg-zinc-950 flex items-center justify-center p-6 text-zinc-300 font-sans">
          <div className="bg-zinc-900 border border-red-900/50 rounded-xl p-8 max-w-3xl w-full shadow-2xl relative">
            <div className="flex items-center gap-4 mb-6">
              <div className="w-12 h-12 bg-red-500/20 rounded-full flex items-center justify-center shrink-0">
                <AlertTriangle className="w-6 h-6 text-red-500" />
              </div>
              <div>
                <h1 className="text-2xl font-bold text-red-100">Application Error Detected</h1>
                <p className="text-sm text-zinc-400 mt-1">Stitch DVR encountered an unexpected frontend error.</p>
              </div>
            </div>
            
            <div className="bg-black/50 border border-zinc-800 rounded-lg p-5 mb-6 relative">
              <div className="flex justify-between items-center mb-3 border-b border-zinc-800 pb-2">
                 <h3 className="text-xs font-bold uppercase tracking-widest text-zinc-500">Debug Readout</h3>
                 <button 
                   onClick={() => { 
                     void safeCopyToClipboard(dbgText);
                     // @ts-ignore
                     this.setState({ copied: true }); 
                     // @ts-ignore
                     setTimeout(() => this.setState({ copied: false }), 2000); 
                   }}
                   className="flex items-center gap-2 text-xs bg-zinc-800 hover:bg-zinc-700 text-zinc-300 px-3 py-1.5 rounded transition-colors w-max cursor-pointer active:scale-95"
                 >
                   <Copy className="w-3.5 h-3.5" />
                   {this.state.copied ? 'Copied to clipboard' : 'Copy for Dev'}
                 </button>
              </div>
              <pre className="text-[11px] font-mono text-red-400 whitespace-pre-wrap overflow-y-auto max-h-[400px] leading-relaxed">
                {dbgText}
              </pre>
            </div>
            <button 
              onClick={() => window.location.reload()} 
              className="bg-red-600 hover:bg-red-500 text-white px-6 py-2.5 rounded-lg font-medium transition-colors w-full tracking-wide cursor-pointer active:scale-[0.98]"
            >
              Reload Application
            </button>
          </div>
        </div>
      );
    }

    // @ts-ignore
    return this.props.children;
  }
}
