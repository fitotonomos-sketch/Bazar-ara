import { apiUrl } from './api';
import type { IntegrationConfig, SiteSettings } from '../types';

interface NotifyEnv {
  siteSettings?: SiteSettings;
  integrationConfig?: IntegrationConfig;
}

export async function sendAdminTelegramMessage(
  env: NotifyEnv,
  message: string
): Promise<boolean> {
  const settings = env.siteSettings;
  const integ = env.integrationConfig;
  if (!integ) return false;
  if (!integ.telegramNotifyNewOrder && !integ.telegramNotifyNewVendor && !integ.telegramNotifyLowStock) {
    return false;
  }
  const enabled =
    settings?.telegramEnabled !== false && integ.telegramEnabled !== false;
  const chatId = (integ.telegramAdminChatId || '').trim();
  if (!enabled || !chatId) return false;
  try {
    const res = await fetch(apiUrl('/api/integrations/telegram/send'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chatId, message: message.slice(0, 2000) }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function sendOrderSms(
  env: NotifyEnv,
  receptor: string,
  message: string
): Promise<boolean> {
  const settings = env.siteSettings;
  const integ = env.integrationConfig;
  if (!integ) return false;
  const enabled = settings?.smsEnabled !== false && integ.smsEnabled !== false;
  if (!enabled) return false;
  try {
    const res = await fetch(apiUrl('/api/integrations/sms/send'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        receptor,
        message: message.slice(0, 600),
        sender: integ.smsSenderLine || undefined,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}
