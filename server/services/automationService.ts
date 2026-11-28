import { decryptSecret, getSupabaseAdmin } from '../config/supabaseConfig.ts';
import { normalizeBdPhone } from './courierService.ts';
import { assertSafeOutboundUrl } from './urlSafety.ts';
import { broadcastToBusiness } from './realtimeBus.ts';

export interface SmsTemplateVariables {
  customer_name?: string;
  order_number?: string;
  total_amount?: number | string;
  status?: string;
  business_name?: string;
  tracking_id?: string;
}

const DEFAULT_SMS_TEMPLATES: Array<{ event_key: string; title: string; body: string }> = [
  {
    event_key: 'order_received',
    title: 'অর্ডার গ্রহণ (Order Received)',
    body: 'প্রিয় {customer_name}, {business_name}-এ আপনার অর্ডার #{order_number} (৳{total_amount}) গৃহীত হয়েছে। ধন্যবাদ!',
  },
  {
    event_key: 'confirmed',
    title: 'অর্ডার কনফার্মড (Confirmed)',
    body: 'প্রিয় {customer_name}, আপনার অর্ডার #{order_number} কনফার্ম হয়েছে। শীঘ্রই ডেলিভারির জন্য পাঠানো হবে। - {business_name}',
  },
  {
    event_key: 'shipped',
    title: 'কুরিয়ারে পাঠানো হয়েছে (Shipped)',
    body: 'প্রিয় {customer_name}, আপনার অর্ডার #{order_number} কুরিয়ারে পাঠানো হয়েছে। ট্র্যাকিং আইডি: {tracking_id} - {business_name}',
  },
  {
    event_key: 'delivered',
    title: 'ডেলিভারি সম্পন্ন (Delivered)',
    body: 'ধন্যবাদ {customer_name}! আপনার অর্ডার #{order_number} ডেলিভারি সম্পন্ন হয়েছে। আবারো আমাদের সাথেই থাকুন। - {business_name}',
  },
  {
    event_key: 'cancelled',
    title: 'অর্ডার বাতিল (Cancelled)',
    body: 'প্রিয় {customer_name}, আপনার অর্ডার #{order_number} বাতিল করা হয়েছে। কোনো সহায়তার জন্য যোগাযোগ করুন। - {business_name}',
  },
];

export async function ensureDefaultSmsTemplates(businessId: string) {
  const admin = getSupabaseAdmin();
  const { data: existing } = await admin.from('sms_templates').select('*').eq('business_id', businessId);
  if (existing && existing.length > 0) return existing;

  const rows = DEFAULT_SMS_TEMPLATES.map((t) => ({
    business_id: businessId,
    event_key: t.event_key,
    title: t.title,
    body: t.body,
    is_active: true,
  }));
  await admin.from('sms_templates').upsert(rows, { onConflict: 'business_id,event_key', ignoreDuplicates: true });
  const { data: refreshed } = await admin.from('sms_templates').select('*').eq('business_id', businessId);
  return refreshed || [];
}

export function renderTemplateText(template: string, vars: SmsTemplateVariables): string {
  return String(template || '')
    .replace(/\{customer_name\}/g, String(vars.customer_name || 'Customer'))
    .replace(/\{order_number\}/g, String(vars.order_number || ''))
    .replace(/\{total_amount\}/g, String(vars.total_amount ?? 0))
    .replace(/\{status\}/g, String(vars.status || ''))
    .replace(/\{business_name\}/g, String(vars.business_name || 'BeXpar Store'))
    .replace(/\{tracking_id\}/g, String(vars.tracking_id || 'N/A'));
}

export async function dispatchSms(params: {
  businessId: string;
  phone: string;
  message: string;
  eventKey?: string;
  orderId?: string | null;
}): Promise<{ ok: boolean; status: string; response: string }> {
  const admin = getSupabaseAdmin();
  const cleanPhone = normalizeBdPhone(params.phone) || params.phone.trim();
  if (!cleanPhone) {
    return { ok: false, status: 'failed', response: 'Invalid recipient phone number.' };
  }

  const { data: cfg } = await admin
    .from('sms_configs')
    .select('*')
    .eq('business_id', params.businessId)
    .maybeSingle();

  if (!cfg || !cfg.is_active) {
    return { ok: false, status: 'skipped', response: 'SMS gateway is not active.' };
  }

  const apiKey = decryptSecret(String(cfg.api_key_encrypted || ''));
  const apiSecret = decryptSecret(String(cfg.api_secret_encrypted || ''));
  const senderId = String(cfg.sender_id || '').trim();
  const provider = String(cfg.provider || 'bulksmsbd');

  let ok = false;
  let respText = '';

  try {
    if (provider === 'bulksmsbd') {
      const url = new URL('https://bulksmsbd.net/api/smsapi');
      url.searchParams.set('api_key', apiKey);
      url.searchParams.set('type', 'text');
      url.searchParams.set('number', cleanPhone.startsWith('88') ? cleanPhone : `88${cleanPhone}`);
      url.searchParams.set('senderid', senderId);
      url.searchParams.set('message', params.message);
      const r = await fetch(url.toString(), { signal: AbortSignal.timeout(8000) });
      respText = await r.text();
      ok = r.ok && !/"response_code"\s*:\s*10/.test(respText);
    } else if (provider === 'greenweb') {
      const form = new URLSearchParams({
        token: apiKey,
        to: cleanPhone,
        message: params.message,
      });
      const r = await fetch('https://api.greenweb.com.bd/api.php', {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(8000),
      });
      respText = await r.text();
      ok = r.ok && /ok/i.test(respText);
    } else if (provider === 'sslwireless') {
      const base = cfg.api_url ? await assertSafeOutboundUrl(cfg.api_url) : 'https://smsplus.sslwireless.com/api/v3/send-sms';
      const r = await fetch(base, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          api_token: apiKey,
          sid: senderId,
          msisdn: cleanPhone.startsWith('88') ? cleanPhone : `88${cleanPhone}`,
          sms: params.message,
          csms_id: `bx_${Date.now()}`,
        }),
        signal: AbortSignal.timeout(8000),
      });
      respText = await r.text();
      ok = r.ok;
    } else if (provider === 'twilio') {
      const accountSid = apiSecret; // store Twilio Account SID in secret and Auth Token in api_key
      const auth = Buffer.from(`${accountSid}:${apiKey}`).toString('base64');
      const toNum = cleanPhone.startsWith('+') ? cleanPhone : `+88${cleanPhone}`;
      const form = new URLSearchParams({
        To: toNum,
        From: senderId,
        Body: params.message,
      });
      const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`, {
        method: 'POST',
        headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
        signal: AbortSignal.timeout(8000),
      });
      respText = await r.text();
      ok = r.ok;
    } else {
      const safeUrl = await assertSafeOutboundUrl(String(cfg.api_url || ''));
      const r = await fetch(safeUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        },
        body: JSON.stringify({
          to: cleanPhone,
          sender_id: senderId,
          message: params.message,
          event: params.eventKey || 'custom',
        }),
        signal: AbortSignal.timeout(8000),
      });
      respText = await r.text();
      ok = r.ok;
    }
  } catch (err) {
    ok = false;
    respText = err instanceof Error ? err.message : 'SMS request error';
  }

  try {
    await admin.from('sms_logs').insert({
      business_id: params.businessId,
      order_id: params.orderId || null,
      recipient_phone: cleanPhone,
      event_key: params.eventKey || 'custom',
      message_body: params.message,
      provider,
      status: ok ? 'sent' : 'failed',
      provider_response: respText.slice(0, 800),
    });
  } catch {
    // Ignore logging failures before migration
  }

  return { ok, status: ok ? 'sent' : 'failed', response: respText.slice(0, 500) };
}

export async function triggerOrderEventSms(params: {
  businessId: string;
  orderId: string;
  eventKey: 'order_received' | 'confirmed' | 'shipped' | 'delivered' | 'cancelled';
  customerPhone: string;
  vars: SmsTemplateVariables;
}) {
  try {
    const admin = getSupabaseAdmin();
    const { data: cfg } = await admin
      .from('sms_configs')
      .select('is_active, auto_send_on_order')
      .eq('business_id', params.businessId)
      .maybeSingle();

    if (!cfg || !cfg.is_active || !cfg.auto_send_on_order) return;

    const { data: tpl } = await admin
      .from('sms_templates')
      .select('body, is_active')
      .eq('business_id', params.businessId)
      .eq('event_key', params.eventKey)
      .maybeSingle();

    const fallback = DEFAULT_SMS_TEMPLATES.find((t) => t.event_key === params.eventKey);
    if (tpl && !tpl.is_active) return;

    const bodyText = renderTemplateText(tpl?.body || fallback?.body || '', params.vars);
    if (!bodyText) return;

    await dispatchSms({
      businessId: params.businessId,
      phone: params.customerPhone,
      message: bodyText,
      eventKey: params.eventKey,
      orderId: params.orderId,
    });
  } catch {
    // Non-blocking SMS automation failure
  }
}

export async function initiateVoiceVerificationCall(params: {
  businessId: string;
  orderId: string;
  publicBaseUrl: string;
  attemptNumber?: number;
}) {
  const admin = getSupabaseAdmin();
  const [{ data: cfg }, { data: order }, { data: biz }] = await Promise.all([
    admin.from('voice_call_configs').select('*').eq('business_id', params.businessId).maybeSingle(),
    admin.from('orders').select('*').eq('id', params.orderId).eq('business_id', params.businessId).maybeSingle(),
    admin.from('businesses').select('name').eq('id', params.businessId).maybeSingle(),
  ]);

  if (!order) throw new Error('Order not found.');
  if (!cfg || !cfg.is_active) throw new Error('Voice call verification is not enabled or configured.');

  const phone = normalizeBdPhone(order.customer_phone) || order.customer_phone;
  const renderedScript = renderTemplateText(cfg.script_template || '', {
    customer_name: order.customer_name,
    order_number: order.order_number,
    total_amount: order.total_amount,
    business_name: biz?.name || 'BeXpar Store',
  });

  const { data: logRow, error: logErr } = await admin
    .from('voice_call_logs')
    .insert({
      business_id: params.businessId,
      order_id: order.id,
      recipient_phone: phone,
      provider: cfg.provider,
      attempt_number: params.attemptNumber || 1,
      call_status: 'initiating',
      customer_response: 'pending',
      transcript: renderedScript,
    })
    .select('*')
    .single();

  if (logErr || !logRow) throw new Error(logErr?.message || 'Failed to log voice call.');

  const token = decryptSecret(String(cfg.auth_token_encrypted || ''));
  let callSid = '';
  let callStatus = 'initiated';
  let errorMsg = '';

  try {
    if (cfg.provider === 'twilio') {
      if (!cfg.account_sid || !token || !cfg.caller_id) {
        throw new Error('Twilio Account SID, Auth Token, and Caller ID are required.');
      }
      const toNum = phone.startsWith('+') ? phone : `+88${phone}`;
      const twimlUrl = `${params.publicBaseUrl}/api/webhooks/voice/twiml/${logRow.id}`;
      const form = new URLSearchParams({
        To: toNum,
        From: cfg.caller_id,
        Url: twimlUrl,
      });
      const auth = Buffer.from(`${cfg.account_sid}:${token}`).toString('base64');
      const r = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(cfg.account_sid)}/Calls.json`,
        {
          method: 'POST',
          headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
          body: form.toString(),
          signal: AbortSignal.timeout(8000),
        }
      );
      const json = (await r.json().catch(() => ({}))) as { sid?: string; message?: string; status?: string };
      if (!r.ok) throw new Error(json.message || `Twilio call failed (HTTP ${r.status})`);
      callSid = json.sid || '';
      callStatus = json.status || 'queued';
    } else {
      const safeUrl = await assertSafeOutboundUrl(String(cfg.api_url || ''));
      const r = await fetch(safeUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          call_log_id: logRow.id,
          business_id: params.businessId,
          order_id: order.id,
          order_number: order.order_number,
          customer_name: order.customer_name,
          phone,
          total_amount: order.total_amount,
          language: cfg.call_language,
          script: renderedScript,
          callback_url: `${params.publicBaseUrl}/api/webhooks/voice/callback/${logRow.id}`,
        }),
        signal: AbortSignal.timeout(8000),
      });
      const json = (await r.json().catch(() => ({}))) as { call_sid?: string; status?: string; message?: string };
      if (!r.ok) throw new Error(json.message || `Voice webhook failed (HTTP ${r.status})`);
      callSid = json.call_sid || `custom_${Date.now()}`;
      callStatus = json.status || 'initiated';
    }
  } catch (err) {
    callStatus = 'failed';
    errorMsg = err instanceof Error ? err.message : 'Call initiation failed';
  }

  const { data: updatedLog } = await admin
    .from('voice_call_logs')
    .update({
      call_sid: callSid,
      call_status: callStatus,
      updated_at: new Date().toISOString(),
    })
    .eq('id', logRow.id)
    .select('*')
    .single();

  if (errorMsg) throw new Error(errorMsg);
  broadcastToBusiness(params.businessId, 'voice:updated', updatedLog);
  return updatedLog;
}
