import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'خطای غیرمنتظره‌ای رخ داده است.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('UI ErrorBoundary caught:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      const isModuleFetchError =
        /Failed to fetch dynamically imported module|Loading chunk|Importing a module script failed/i.test(
          this.state.message
        );
      let friendly = 'در بارگذاری این بخش مشکلی پیش آمد. لطفاً صفحه را تازه‌سازی کنید.';
      if (isModuleFetchError) {
        friendly =
          'اتصال هنگام بارگذاری این بخش قطع شد یا نسخه جدیدی از برنامه فعال شده است. لطفاً دکمه بارگذاری مجدد را بزنید.';
      } else if (this.state.message.includes('Quota exceeded')) {
        friendly = 'سهمیه روزانه رایگان پایگاه داده به پایان رسیده است. لطفاً فردا دوباره تلاش کنید.';
      } else if (this.state.message.includes('permission') || this.state.message.includes('insufficient')) {
        friendly = 'دسترسی شما برای انجام این عملیات کافی نیست. لطفاً وارد حساب مجاز شوید.';
      }
      return (
        <div className="min-h-screen flex items-center justify-center bg-neutral-50 dark:bg-[#0B0D11] p-6">
          <div className="max-w-md w-full bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-8 text-center">
            <AlertTriangle className="w-10 h-10 text-rose-600 mx-auto mb-4" />
            <h2 className="text-lg font-bold text-neutral-900 dark:text-neutral-100 mb-2">
              مشکل در نمایش صفحه
            </h2>
            <p className="text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed mb-6">
              {friendly}
            </p>
            <button
              onClick={() => {
                if (isModuleFetchError && typeof window !== 'undefined') {
                  window.location.reload();
                  return;
                }
                this.setState({ hasError: false, message: '' });
              }}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#C81E3A] text-white text-sm font-medium hover:bg-[#A5162E] transition-colors cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              {isModuleFetchError ? 'بارگذاری مجدد صفحه' : 'تلاش مجدد'}
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
