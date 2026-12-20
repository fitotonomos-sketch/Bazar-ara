import { apiUrl } from '../lib/api';
import { useEffect, useState } from 'react';
import { Bot, Send } from 'lucide-react';
import type { IntegrationConfig, Product, SiteSettings } from '../types';
import { formatNumberFa, formatToman } from '../lib/format';

interface AiAssistantPanelProps {
  products: Product[];
  siteSettings: SiteSettings;
  integrationConfig: IntegrationConfig;
  compact?: boolean;
}

interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
}

export function AiAssistantPanel({
  products,
  siteSettings,
  integrationConfig,
  compact = false,
}: AiAssistantPanelProps) {
  const aiEnabled =
    siteSettings.aiEnabled !== false &&
    siteSettings.aiModesShoppingEnabled !== false &&
    integrationConfig.aiAdvisorEnabled !== false;
  const welcomeMessage =
    siteSettings.aiWelcomeMessage ||
    'سلام! من دستیار خرید هوشمند هستم. بودجه یا نیاز خود را بنویسید تا بهترین گزینه را از بین فروشگاه‌های معتبر به شما پیشنهاد بدهم.';
  const maxLen = siteSettings.aiMaxPromptLength ?? integrationConfig.aiMaxPromptLength ?? 600;
  const quickPrompts =
    siteSettings.aiQuickPrompts && siteSettings.aiQuickPrompts.length > 0
      ? siteSettings.aiQuickPrompts
      : [
          'برای کار برنامه‌نویسی و طراحی تا ۸۰ میلیون چه لپ‌تاپی پیشنهاد می‌دهی؟',
          'بهترین هدفون برای سفر و حذف نویز با بودجه زیر ۲۰ میلیون کدام است؟',
        ];

  const [messages, setMessages] = useState<ChatMessage[]>([
    { role: 'assistant', text: welcomeMessage },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Keep the welcome message in sync when admin changes it and no conversation has started yet.
  useEffect(() => {
    setMessages((prev) => {
      if (prev.length === 1 && prev[0].role === 'assistant') {
        return [{ role: 'assistant', text: welcomeMessage }];
      }
      return prev;
    });
  }, [welcomeMessage]);

  if (!aiEnabled) {
    return (
      <section className="max-w-3xl mx-auto px-4 md:px-6 py-16 text-center">
        <div className="glass-surface border border-white/70 dark:border-neutral-800/80 rounded-3xl p-10">
          <Bot className="w-12 h-12 text-neutral-300 dark:text-neutral-700 mx-auto mb-3" />
        <h1 className="text-xl font-bold text-neutral-900 dark:text-white mb-2">
          دستیار هوشمند در حال حاضر غیرفعال است
        </h1>
        <p className="text-sm text-neutral-500">
          مدیر سایت این بخش را موقتاً غیرفعال کرده است. لطفاً محصولات را از صفحه اصلی بررسی و جستجو کنید.
        </p>
        </div>
      </section>
    );
  }

  const catalogContext = products
    .filter((p) => p.status === 'published' && p.stock > 0)
    .slice(0, 30)
    .map(
      (p) =>
        `- ${p.title} | دسته: ${p.category} | فروشنده: ${p.storeName} | قیمت: ${formatToman(p.price)} | موجودی: ${p.stock}`
    )
    .join('\n');

  const activeProvider = integrationConfig.aiActiveProvider || 'gemini';
  const activeModel =
    activeProvider === 'openai'
      ? integrationConfig.aiOpenAiModel
      : activeProvider === 'openrouter'
      ? integrationConfig.aiOpenRouterModel
      : activeProvider === 'custom'
      ? integrationConfig.aiCustomModel
      : integrationConfig.aiGeminiModel;

  const sendPrompt = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || loading) return;
    if (trimmed.length > maxLen) {
      setError(`حداکثر طول مجاز پیام ${formatNumberFa(maxLen)} کاراکتر است.`);
      return;
    }

    setError('');
    setMessages((prev) => [...prev, { role: 'user', text: trimmed }]);
    setInput('');
    setLoading(true);

    try {
      const res = await fetch(apiUrl('/api/ai/assistant'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'shopping_advisor',
          prompt: trimmed,
          context: `لیست کالاهای موجود در ${siteSettings.siteName}:\n${catalogContext}`,
          provider: activeProvider,
          model: activeModel || undefined,
          customBaseUrl:
            activeProvider === 'custom' ? integrationConfig.aiCustomBaseUrl || undefined : undefined,
          systemPrompt: integrationConfig.aiSystemPromptShopping || undefined,
          fallbackToGemini: integrationConfig.aiFallbackToGemini !== false,
          maxPromptLength: maxLen,
          dailyLimit: siteSettings.aiDailyLimit ?? integrationConfig.aiDailyLimitPerUser ?? 30,
          cooldownSec: integrationConfig.aiRequestCooldownSec ?? 3,
        }),
      });
      const rawText = await res.text();
      let data: { text?: string; error?: string } = {};
      try {
        data = JSON.parse(rawText) as { text?: string; error?: string };
      } catch {
        data = {};
      }
      if (!res.ok) {
        setError(data.error || 'خطا در دریافت پاسخ از هوش مصنوعی.');
        return;
      }
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', text: data.text || 'پاسخی دریافت نشد.' },
      ]);
    } catch {
      setError('عدم دسترسی به سرور هوش مصنوعی.');
    } finally {
      setLoading(false);
    }
  };

  const chatBody = (
    <>
      <div className={`flex-1 overflow-y-auto space-y-3 ${compact ? 'p-3.5' : 'p-6 max-h-[520px]'}`}>
        {messages.map((msg, idx) => (
          <div
            key={idx}
            className={`flex ${msg.role === 'user' ? 'justify-start' : 'justify-end'}`}
          >
            <div
              className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 leading-6 whitespace-pre-line ${
                compact ? 'text-xs' : 'text-sm leading-7 px-4 py-3'
              } ${
                msg.role === 'user'
                  ? 'brand-btn text-white'
                  : 'bg-neutral-100 dark:bg-neutral-800/90 border border-neutral-200/70 dark:border-neutral-700 text-neutral-900 dark:text-neutral-100'
              }`}
            >
              {msg.text}
            </div>
          </div>
        ))}
        {loading && (
          <div className="flex justify-end">
            <div className="bg-neutral-100 dark:bg-neutral-800 rounded-2xl px-3.5 py-2 text-xs text-neutral-500">
              در حال بررسی محصولات و آماده‌سازی پیشنهاد...
            </div>
          </div>
        )}
      </div>

      <div className={`border-t border-neutral-200 dark:border-neutral-800 space-y-2.5 bg-neutral-50/90 dark:bg-neutral-900/60 shrink-0 ${compact ? 'p-3' : 'p-4 space-y-3'}`}>
        <div className={`flex gap-1.5 ${compact ? 'overflow-x-auto pb-0.5' : 'flex-wrap gap-2'}`}>
          {quickPrompts.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => void sendPrompt(s)}
              disabled={loading}
              className={`px-2.5 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300 hover:border-[#C81E3A] transition-colors cursor-pointer ${
                compact ? 'text-[10px] whitespace-nowrap shrink-0 max-w-[230px] truncate' : 'text-xs px-3'
              }`}
            >
              {s}
            </button>
          ))}
        </div>

          {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendPrompt(input);
            }}
            className="flex gap-2"
          >
            <input
              value={input}
              maxLength={maxLen}
              onChange={(e) => setInput(e.target.value)}
              placeholder="سؤال خود را درباره محصولات، مقایسه یا بودجه بنویسید..."
              className="flex-1 px-4 py-3 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 focus:outline-none focus:ring-2 focus:ring-[#C81E3A]/30"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="brand-btn px-5 py-3 rounded-xl text-white text-sm font-semibold disabled:opacity-50 inline-flex items-center gap-2 shrink-0 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              ارسال
            </button>
          </form>
          <p className="text-[10px] text-neutral-500 text-left tabular-nums">
            {formatNumberFa(input.length)} / {formatNumberFa(maxLen)} کاراکتر
          </p>
        </div>
      </>
    );

  if (compact) {
    return <div className="flex-1 min-h-0 flex flex-col">{chatBody}</div>;
  }

  return (
    <section className="max-w-4xl mx-auto px-4 md:px-6 py-10">
      <div className="mb-6">
        <div className="flex items-center gap-2.5 mb-2">
          <Bot className="w-6 h-6 text-[#C81E3A]" />
          <h1 className="text-2xl font-bold text-neutral-900 dark:text-white">
            {siteSettings.aiTitle || 'دستیار خرید هوشمند'}
          </h1>
        </div>
        <p className="text-sm text-neutral-600 dark:text-neutral-400">
          {siteSettings.aiSubtitle ||
            'مقایسه محصولات، بررسی مشخصات و انتخاب بهترین فروشنده بر اساس نیاز و بودجه واقعی شما.'}
        </p>
      </div>

      <div className="glass-surface border border-white/70 dark:border-neutral-800/80 rounded-3xl overflow-hidden flex flex-col min-h-[480px] smooth-enter">
        {chatBody}
      </div>
    </section>
  );
}
