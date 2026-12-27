import { Component, type ErrorInfo, type ReactNode } from 'react';
import { logFrontend } from '../utils/frontendLogger';

interface AppErrorBoundaryProps {
  windowLabel: string;
  children: ReactNode;
}

interface AppErrorBoundaryState {
  hasError: boolean;
}

/**
 * 최상위 React 렌더링 오류를 포착해 백엔드 로거로 전달하고 빈 화면 대신 복구 안내를 표시합니다.
 */
export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  public state: AppErrorBoundaryState = { hasError: false };

  public static getDerivedStateFromError(): AppErrorBoundaryState {
    return { hasError: true };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    const stack = (info.componentStack || '').trim().slice(0, 300);
    logFrontend(
      'ERROR',
      `error_boundary::${this.props.windowLabel}`,
      `렌더링 오류: ${error.message} stack=${stack}`,
    );
  }

  public render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="w-screen h-screen flex flex-col items-center justify-center gap-3 bg-[var(--bg-frame,#F5F4F0)] text-[var(--text-primary,#141413)] p-6 text-center">
          <p className="text-sm font-medium">화면을 불러오는 중 문제가 발생했습니다.</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-black text-white"
          >
            다시 불러오기
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
