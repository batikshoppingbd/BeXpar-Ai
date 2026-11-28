import crypto from 'crypto';
import { Router } from 'express';
import { decryptSecret, encryptSecret, getSupabaseAdmin } from '../config/supabaseConfig.ts';
import { createNotification, writeAuditLog } from '../db/repository.ts';
import { requireAuth, requireBusinessAccess, requireFeature, type AuthedRequest } from '../middleware/auth.ts';
import {
  dispatchSms,
  ensureDefaultSmsTemplates,
  initiateVoiceVerificationCall,
  triggerOrderEventSms,
} from '../services/automationService.ts';
import { resolveAppBaseUrl, sendMetaCapiEvent } from '../services/metaService.ts';
import { evaluateOrderRisk } from '../services/orderRisk.ts';
import { broadcastToBusiness } from '../services/realtimeBus.ts';
import { assertSafeOutboundUrl, escapeHtml } from '../services/urlSafety.ts';

const router = Router();

// ==================== SMS AUTOMATION ====================

router.get('/businesses/:businessId/sms/overview', requireAuth, requireBusinessAccess('settings'), requireFeature('sms_automation'), async (req: AuthedRequest, res) => {
  try {
    const admin = getSupabaseAdmin();
    const businessId = req.businessId!;
    const [{ data: cfg }, templates, { data: logs }] = await Promise.all([
      admin.from('sms_configs').select('*').eq('business_id', businessId).maybeSingle(),
      ensureDefaultSmsTemplates(businessId),
      admin.from('sms_logs').select('*').eq('business_id', businessId).order('created_at', { ascending: false }).limit(50),
    ]);

    const safeConfig = cfg
      ? {
          id: cfg.id,
          business_id: cfg.business_id,
          provider: cfg.provider,
          sender_id: cfg.sender_id,
          api_url: cfg.api_url,
          is_active: cfg.is_active,
          auto_send_on_order: cfg.auto_send_on_order,
          balance_cache: cfg.balance_cache,
          updated_at: cfg.updated_at,
          has_api_key: Boolean(cfg.api_key_encrypted),
          has_api_secret: Boolean(cfg.api_secret_encrypted),
        }
      : null;

    return res.json({ config: safeConfig, templates, logs: logs || [] });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load SMS overview.' });
  }
});

router.put('/businesses/:businessId/sms/config', requireAuth, requireBusinessAccess('settings'), requireFeature('sms_automation'), async (req: AuthedRequest, res) => {
  try {
    const admin = getSupabaseAdmin();
    const { provider, sender_id, api_url, api_key, api_secret, is_active, auto_send_on_order } = req.body as Record<string, unknown>;
    const cleanUrl = typeof api_url === 'string' && api_url.trim() ? await assertSafeOutboundUrl(api_url.trim()) : '';

    const payload: Record<string, unknown> = {
      business_id: req.businessId!,
      provider: String(provider || 'bulksmsbd'),
      sender_id: String(sender_id || '').trim(),
      api_url: cleanUrl,
      is_active: Boolean(is_active),
      auto_send_on_order: auto_send_on_order !== false,
      updated_at: new Date().toISOString(),
    };
    if (typeof api_key === 'string' && api_key.trim()) payload.api_key_encrypted = encryptSecret(api_key.trim());
    if (typeof api_secret === 'string' && api_secret.trim()) payload.api_secret_encrypted = encryptSecret(api_secret.trim());

    const { data, error } = await admin.from('sms_configs').upsert(payload, { onConflict: 'business_id' }).select('*').single();
    if (error) return res.status(400).json({ error: error.message });

    return res.json({
      config: {
        ...data,
        api_key_encrypted: undefined,
        api_secret_encrypted: undefined,
        has_api_key: Boolean(data.api_key_encrypted),
        has_api_secret: Boolean(data.api_secret_encrypted),
      },
    });
  } catch (err) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save SMS configuration.' });
  }
});

router.put('/businesses/:businessId/sms/templates', requireAuth, requireBusinessAccess('settings'), requireFeature('sms_automation'), async (req: AuthedRequest, res) => {
  try {
    const admin = getSupabaseAdmin();
    const { event_key, title, body, is_active } = req.body as {
      event_key?: string;
      title?: string;
      body?: string;
      is_active?: boolean;
    };
    if (!event_key || !body?.trim()) return res.status(400).json({ error: 'Template event key and body are required.' });

    const { data, error } = await admin
      .from('sms_templates')
      .upsert(
        {
          business_id: req.businessId!,
          event_key,
          title: (title || event_key).trim(),
          body: body.trim(),
          is_active: is_active !== false,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'business_id,event_key' }
      )
      .select('*')
      .single();

    if (error) return res.status(400).json({ error: error.message });
    return res.json({ template: data });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update SMS template.' });
  }
});

router.post('/businesses/:businessId/sms/test', requireAuth, requireBusinessAccess('settings'), requireFeature('sms_automation'), async (req: AuthedRequest, res) => {
  try {
    const { phone, message } = req.body as { phone?: string; message?: string };
    if (!phone?.trim()) return res.status(400).json({ error: 'Recipient phone number is required.' });
    const result = await dispatchSms({
      businessId: req.businessId!,
      phone: phone.trim(),
      message: message?.trim() || 'BeXpar AI SMS Test Message: Your gateway integration is working!',
      eventKey: 'custom',
    });
    return res.json(result);
  } catch (err) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'SMS test failed.' });
  }
});

router.post('/businesses/:businessId/sms/balance', requireAuth, requireBusinessAccess('settings'), async (req: AuthedRequest, res) => {
  try {
    const admin = getSupabaseAdmin();
    const { data: cfg } = await admin.from('sms_configs').select('*').eq('business_id', req.businessId!).maybeSingle();
    if (!cfg || !cfg.api_key_encrypted) return res.status(400).json({ error: 'Save your SMS API key first.' });

    const apiKey = decryptSecret(cfg.api_key_encrypted);
    let balanceText = 'Check in provider dashboard';
    if (cfg.provider === 'bulksmsbd') {
      const r = await fetch(`https://bulksmsbd.net/api/getBalanceApi?api_key=${encodeURIComponent(apiKey)}`);
      const j = (await r.json().catch(() => ({}))) as { balance?: string | number };
      if (j.balance !== undefined) balanceText = `৳${j.balance}`;
    } else if (cfg.provider === 'greenweb') {
      const r = await fetch(`https://api.greenweb.com.bd/g_api.php?token=${encodeURIComponent(apiKey)}&balance`);
      balanceText = (await r.text()).trim() || balanceText;
    }

    await admin.from('sms_configs').update({ balance_cache: balanceText, updated_at: new Date().toISOString() }).eq('id', cfg.id);
    return res.json({ balance: balanceText });
  } catch (err) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Balance check failed.' });
  }
});

// ==================== AI VOICE CALL VERIFICATION ====================

router.get('/businesses/:businessId/voice/overview', requireAuth, requireBusinessAccess('orders'), requireFeature('voice_verification'), async (req: AuthedRequest, res) => {
  try {
    const admin = getSupabaseAdmin();
    const businessId = req.businessId!;
    const [{ data: cfg }, { data: logs }] = await Promise.all([
      admin.from('voice_call_configs').select('*').eq('business_id', businessId).maybeSingle(),
      admin.from('voice_call_logs').select('*, order:orders(order_number, customer_name, total_amount, order_status)').eq('business_id', businessId).order('created_at', { ascending: false }).limit(50),
    ]);

    const safeConfig = cfg
      ? {
          id: cfg.id,
          business_id: cfg.business_id,
          provider: cfg.provider,
          caller_id: cfg.caller_id,
          api_url: cfg.api_url,
          account_sid: cfg.account_sid,
          is_active: cfg.is_active,
          auto_call_new_orders: cfg.auto_call_new_orders,
          max_retries: cfg.max_retries,
          call_language: cfg.call_language,
          script_template: cfg.script_template,
          has_auth_token: Boolean(cfg.auth_token_encrypted),
          updated_at: cfg.updated_at,
        }
      : null;

    return res.json({ config: safeConfig, logs: logs || [] });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load voice verification.' });
  }
});

router.put('/businesses/:businessId/voice/config', requireAuth, requireBusinessAccess('settings'), requireFeature('voice_verification'), async (req: AuthedRequest, res) => {
  try {
    const admin = getSupabaseAdmin();
    const b = req.body as Record<string, unknown>;
    const cleanUrl = typeof b.api_url === 'string' && b.api_url.trim() ? await assertSafeOutboundUrl(b.api_url.trim()) : '';

    const payload: Record<string, unknown> = {
      business_id: req.businessId!,
      provider: b.provider === 'custom_webhook' ? 'custom_webhook' : 'twilio',
      caller_id: String(b.caller_id || '').trim(),
      api_url: cleanUrl,
      account_sid: String(b.account_sid || '').trim(),
      is_active: Boolean(b.is_active),
      auto_call_new_orders: Boolean(b.auto_call_new_orders),
      max_retries: Math.min(5, Math.max(1, Number(b.max_retries || 2))),
      call_language: b.call_language === 'en' ? 'en' : 'bn',
      ...(b.script_template ? { script_template: String(b.script_template) } : {}),
      updated_at: new Date().toISOString(),
    };
    if (typeof b.auth_token === 'string' && b.auth_token.trim()) {
      payload.auth_token_encrypted = encryptSecret(b.auth_token.trim());
    }

    const { data, error } = await admin.from('voice_call_configs').upsert(payload, { onConflict: 'business_id' }).select('*').single();
    if (error) return res.status(400).json({ error: error.message });

    return res.json({
      config: {
        ...data,
        auth_token_encrypted: undefined,
        has_auth_token: Boolean(data.auth_token_encrypted),
      },
    });
  } catch (err) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save voice call settings.' });
  }
});

router.post('/businesses/:businessId/orders/:orderId/voice-verify', requireAuth, requireBusinessAccess('orders'), requireFeature('voice_verification'), async (req: AuthedRequest, res) => {
  try {
    const log = await initiateVoiceVerificationCall({
      businessId: req.businessId!,
      orderId: req.params.orderId,
      publicBaseUrl: resolveAppBaseUrl(req),
    });
    return res.json({ callLog: log });
  } catch (err) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to start voice verification call.' });
  }
});

// Public Twilio TwiML & Gather Webhooks (escaped XML output)
router.all('/webhooks/voice/twiml/:logId', async (req, res) => {
  const admin = getSupabaseAdmin();
  const { data: log } = await admin.from('voice_call_logs').select('*').eq('id', req.params.logId).maybeSingle();
  const script = escapeHtml(log?.transcript || 'Press 1 to confirm your order or press 2 to cancel.');
  const gatherAction = escapeHtml(`${resolveAppBaseUrl(req)}/api/webhooks/voice/gather/${req.params.logId}`);
  const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Gather numDigits="1" action="${gatherAction}" method="POST" timeout="8">
    <Say language="bn-BD">${script}</Say>
  </Gather>
  <Say>No input received. Goodbye.</Say>
</Response>`;
  res.type('text/xml').send(twiml);
});

router.post('/webhooks/voice/gather/:logId', async (req, res) => {
  try {
    const admin = getSupabaseAdmin();
    const digits = String((req.body as { Digits?: string })?.Digits || '').trim();
    const { data: log } = await admin.from('voice_call_logs').select('*').eq('id', req.params.logId).maybeSingle();
    if (log) {
      const responseStatus = digits === '1' ? 'confirmed' : digits === '2' ? 'cancelled' : 'no_answer';
      await admin
        .from('voice_call_logs')
        .update({
          dtmf_digit: digits,
          customer_response: responseStatus,
          call_status: 'completed',
          updated_at: new Date().toISOString(),
        })
        .eq('id', log.id);

      if (log.order_id && (responseStatus === 'confirmed' || responseStatus === 'cancelled')) {
        const { data: ord } = await admin.from('orders').select('id, order_status').eq('id', log.order_id).maybeSingle();
        if (ord && ord.order_status !== responseStatus) {
          await admin.from('orders').update({ order_status: responseStatus, updated_at: new Date().toISOString() }).eq('id', ord.id);
          await admin.from('order_status_history').insert({
            business_id: log.business_id,
            order_id: ord.id,
            old_status: ord.order_status,
            new_status: responseStatus,
            note: `Voice Call Verification DTMF (${digits})`,
          });
        }
      }
      broadcastToBusiness(log.business_id, 'voice:updated', { id: log.id, customer_response: responseStatus });
    }
    const ack = digits === '1' ? 'আপনার অর্ডারটি কনফার্ম করা হয়েছে। ধন্যবাদ!' : 'আপনার অর্ডারটি বাতিল করা হয়েছে। ধন্যবাদ।';
    res.type('text/xml').send(`<?xml version="1.0" encoding="UTF-8"?><Response><Say>${escapeHtml(ack)}</Say></Response>`);
  } catch {
    res.type('text/xml').send('<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>');
  }
});

router.post('/webhooks/voice/callback/:logId', async (req, res) => {
  try {
    const admin = getSupabaseAdmin();
    const { customer_response, call_status, duration_seconds, transcript, dtmf_digit } = req.body as {
      customer_response?: 'confirmed' | 'cancelled' | 'no_answer' | 'busy';
      call_status?: string;
      duration_seconds?: number;
      transcript?: string;
      dtmf_digit?: string;
    };
    const { data: log } = await admin.from('voice_call_logs').select('*').eq('id', req.params.logId).maybeSingle();
    if (!log) return res.status(404).json({ error: 'Call log not found.' });

    const nextResp = customer_response || 'no_answer';
    await admin
      .from('voice_call_logs')
      .update({
        customer_response: nextResp,
        call_status: call_status || 'completed',
        duration_seconds: Number(duration_seconds || 0),
        ...(transcript ? { transcript } : {}),
        ...(dtmf_digit ? { dtmf_digit } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq('id', log.id);

    if (log.order_id && (nextResp === 'confirmed' || nextResp === 'cancelled')) {
      const { data: ord } = await admin.from('orders').select('id, order_status').eq('id', log.order_id).maybeSingle();
      if (ord && ord.order_status !== nextResp) {
        await admin.from('orders').update({ order_status: nextResp, updated_at: new Date().toISOString() }).eq('id', ord.id);
        await admin.from('order_status_history').insert({
          business_id: log.business_id,
          order_id: ord.id,
          old_status: ord.order_status,
          new_status: nextResp,
          note: 'Auto-updated from AI Voice Verification callback',
        });
      }
    }
    broadcastToBusiness(log.business_id, 'voice:updated', { id: log.id, customer_response: nextResp });
    return res.json({ received: true });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Callback failed.' });
  }
});

// ==================== WEBSITE & STORE INTEGRATIONS (WOOCOMMERCE / SHOPIFY / CUSTOM) ====================

router.get('/businesses/:businessId/store-integrations', requireAuth, requireBusinessAccess('settings'), requireFeature('store_integrations'), async (req: AuthedRequest, res) => {
  try {
    const admin = getSupabaseAdmin();
    const { data, error } = await admin
      .from('store_integrations')
      .select('id, business_id, platform, store_name, store_url, consumer_key_encrypted, consumer_secret_encrypted, webhook_secret_encrypted, is_active, sync_orders, sync_products, last_synced_at, metadata, updated_at')
      .eq('business_id', req.businessId!);
    if (error) return res.status(400).json({ error: error.message });

    const baseUrl = resolveAppBaseUrl(req);
    const items = (data || []).map((row) => ({
      id: row.id,
      platform: row.platform,
      store_name: row.store_name,
      store_url: row.store_url,
      is_active: row.is_active,
      sync_orders: row.sync_orders,
      sync_products: row.sync_products,
      last_synced_at: row.last_synced_at,
      updated_at: row.updated_at,
      has_consumer_key: Boolean(row.consumer_key_encrypted),
      has_consumer_secret: Boolean(row.consumer_secret_encrypted),
      has_webhook_secret: Boolean(row.webhook_secret_encrypted),
      webhook_url: `${baseUrl}/api/webhooks/store/${req.businessId}/${row.platform}`,
    }));
    return res.json({ integrations: items, baseWebhookUrl: `${baseUrl}/api/webhooks/store/${req.businessId}` });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load store integrations.' });
  }
});

router.put('/businesses/:businessId/store-integrations', requireAuth, requireBusinessAccess('settings'), requireFeature('store_integrations'), async (req: AuthedRequest, res) => {
  try {
    const admin = getSupabaseAdmin();
    const { platform, store_name, store_url, consumer_key, consumer_secret, webhook_secret, is_active, sync_orders, sync_products } = req.body as Record<string, unknown>;
    const cleanPlatform = String(platform || '');
    if (!['woocommerce', 'shopify', 'custom_website'].includes(cleanPlatform)) {
      return res.status(400).json({ error: 'Platform must be woocommerce, shopify, or custom_website.' });
    }
    const cleanUrl = typeof store_url === 'string' && store_url.trim() ? await assertSafeOutboundUrl(store_url.trim()) : '';

    const payload: Record<string, unknown> = {
      business_id: req.businessId!,
      platform: cleanPlatform,
      store_name: String(store_name || cleanPlatform).trim(),
      store_url: cleanUrl,
      is_active: is_active !== false,
      sync_orders: sync_orders !== false,
      sync_products: Boolean(sync_products),
      updated_at: new Date().toISOString(),
    };
    if (typeof consumer_key === 'string' && consumer_key.trim()) payload.consumer_key_encrypted = encryptSecret(consumer_key.trim());
    if (typeof consumer_secret === 'string' && consumer_secret.trim()) payload.consumer_secret_encrypted = encryptSecret(consumer_secret.trim());
    if (typeof webhook_secret === 'string' && webhook_secret.trim()) {
      payload.webhook_secret_encrypted = encryptSecret(webhook_secret.trim());
    } else {
      const { data: existing } = await admin.from('store_integrations').select('webhook_secret_encrypted').eq('business_id', req.businessId!).eq('platform', cleanPlatform).maybeSingle();
      if (!existing?.webhook_secret_encrypted) {
        payload.webhook_secret_encrypted = encryptSecret(crypto.randomBytes(20).toString('hex'));
      }
    }

    const { data, error } = await admin.from('store_integrations').upsert(payload, { onConflict: 'business_id,platform' }).select('*').single();
    if (error) return res.status(400).json({ error: error.message });

    await writeAuditLog({
      actorId: req.user!.id,
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      businessId: req.businessId!,
      action: 'store_integration_saved',
      targetType: 'store_integration',
      targetId: cleanPlatform,
    });

    return res.json({ integration: { ...data, consumer_key_encrypted: undefined, consumer_secret_encrypted: undefined, webhook_secret_encrypted: undefined } });
  } catch (err) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save store integration.' });
  }
});

router.delete('/businesses/:businessId/store-integrations/:platform', requireAuth, requireBusinessAccess('settings'), async (req: AuthedRequest, res) => {
  try {
    const admin = getSupabaseAdmin();
    await admin.from('store_integrations').delete().eq('business_id', req.businessId!).eq('platform', req.params.platform);
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to delete integration.' });
  }
});

router.post('/businesses/:businessId/store-integrations/:platform/sync', requireAuth, requireBusinessAccess('settings'), requireFeature('store_integrations'), async (req: AuthedRequest, res) => {
  try {
    const admin = getSupabaseAdmin();
    const businessId = req.businessId!;
    const platform = req.params.platform;
    const { data: cfg } = await admin.from('store_integrations').select('*').eq('business_id', businessId).eq('platform', platform).maybeSingle();
    if (!cfg || !cfg.store_url) return res.status(400).json({ error: 'Configure and save your Store URL & API keys first.' });

    const baseUrl = (await assertSafeOutboundUrl(cfg.store_url)).replace(/\/+$/, '');
    const key = decryptSecret(cfg.consumer_key_encrypted || '');
    const secret = decryptSecret(cfg.consumer_secret_encrypted || '');
    let importedCount = 0;

    if (platform === 'woocommerce') {
      if (!key || !secret) return res.status(400).json({ error: 'WooCommerce Consumer Key and Secret are required.' });
      const auth = Buffer.from(`${key}:${secret}`).toString('base64');
      const r = await fetch(`${baseUrl}/wp-json/wc/v3/orders?per_page=15`, {
        headers: { Authorization: `Basic ${auth}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(10000),
      });
      if (!r.ok) throw new Error(`WooCommerce API error (HTTP ${r.status}). Verify REST API keys & SSL.`);
      const wcOrders = (await r.json()) as Array<{
        id: number;
        number?: string;
        total?: string;
        shipping_total?: string;
        billing?: { first_name?: string; last_name?: string; phone?: string; address_1?: string; city?: string };
        line_items?: Array<{ name?: string; quantity?: number; total?: string; price?: number }>;
      }>;
      for (const wo of wcOrders) {
        const orderNumber = `WC-${wo.number || wo.id}`;
        const { data: exists } = await admin.from('orders').select('id').eq('business_id', businessId).eq('order_number', orderNumber).maybeSingle();
        if (exists) continue;
        const phone = wo.billing?.phone || '01000000000';
        const name = `${wo.billing?.first_name || ''} ${wo.billing?.last_name || ''}`.trim() || 'WooCommerce Customer';
        const addr = wo.billing?.address_1 || wo.billing?.city || 'Website Order';
        const total = Number(wo.total || 0);
        const deliv = Number(wo.shipping_total || 0);
        const risk = await evaluateOrderRisk({ businessId, customerPhone: phone, totalAmount: total });
        const { data: created } = await admin
          .from('orders')
          .insert({
            business_id: businessId,
            order_number: orderNumber,
            customer_name: name,
            customer_phone: phone,
            customer_address: addr,
            district: wo.billing?.city || '',
            subtotal: Math.max(0, total - deliv),
            delivery_charge: deliv,
            total_amount: total,
            payment_method: 'cod',
            payment_status: 'unpaid',
            order_status: 'new',
            order_source: 'woocommerce',
            risk_level: risk.riskLevel,
            risk_reasons: risk.reasons,
            is_duplicate: risk.isDuplicate,
          })
          .select('id')
          .single();
        if (created && wo.line_items?.length) {
          await admin.from('order_items').insert(
            wo.line_items.map((li) => ({
              business_id: businessId,
              order_id: created.id,
              product_name: li.name || 'WooCommerce Item',
              quantity: Math.max(1, Number(li.quantity || 1)),
              unit_price: Number(li.price || 0),
              total_price: Number(li.total || 0),
            }))
          );
        }
        importedCount += 1;
      }
    } else if (platform === 'shopify') {
      if (!secret) return res.status(400).json({ error: 'Shopify Admin API Access Token is required.' });
      const r = await fetch(`${baseUrl}/admin/api/2024-10/orders.json?status=any&limit=15`, {
        headers: { 'X-Shopify-Access-Token': secret, Accept: 'application/json' },
        signal: AbortSignal.timeout(10000),
      });
      if (!r.ok) throw new Error(`Shopify API error (HTTP ${r.status}). Verify Admin Access Token & domain.`);
      const json = (await r.json()) as {
        orders?: Array<{
          id: number;
          name?: string;
          total_price?: string;
          shipping_address?: { name?: string; phone?: string; address1?: string; city?: string };
          customer?: { first_name?: string; last_name?: string; phone?: string };
          line_items?: Array<{ title?: string; quantity?: number; price?: string }>;
        }>;
      };
      for (const so of json.orders || []) {
        const orderNumber = `SH-${String(so.name || so.id).replace('#', '')}`;
        const { data: exists } = await admin.from('orders').select('id').eq('business_id', businessId).eq('order_number', orderNumber).maybeSingle();
        if (exists) continue;
        const phone = so.shipping_address?.phone || so.customer?.phone || '01000000000';
        const name = so.shipping_address?.name || `${so.customer?.first_name || ''} ${so.customer?.last_name || ''}`.trim() || 'Shopify Customer';
        const addr = so.shipping_address?.address1 || so.shipping_address?.city || 'Shopify Order';
        const total = Number(so.total_price || 0);
        const risk = await evaluateOrderRisk({ businessId, customerPhone: phone, totalAmount: total });
        const { data: created } = await admin
          .from('orders')
          .insert({
            business_id: businessId,
            order_number: orderNumber,
            customer_name: name,
            customer_phone: phone,
            customer_address: addr,
            district: so.shipping_address?.city || '',
            subtotal: total,
            total_amount: total,
            order_status: 'new',
            order_source: 'shopify',
            risk_level: risk.riskLevel,
            risk_reasons: risk.reasons,
            is_duplicate: risk.isDuplicate,
          })
          .select('id')
          .single();
        if (created && so.line_items?.length) {
          await admin.from('order_items').insert(
            so.line_items.map((li) => {
              const up = Number(li.price || 0);
              const q = Math.max(1, Number(li.quantity || 1));
              return {
                business_id: businessId,
                order_id: created.id,
                product_name: li.title || 'Shopify Item',
                quantity: q,
                unit_price: up,
                total_price: up * q,
              };
            })
          );
        }
        importedCount += 1;
      }
    } else {
      const r = await fetch(baseUrl, { method: 'GET', signal: AbortSignal.timeout(6000) });
      if (!r.ok) throw new Error(`Custom website endpoint returned HTTP ${r.status}.`);
    }

    await admin.from('store_integrations').update({ last_synced_at: new Date().toISOString() }).eq('id', cfg.id);
    return res.json({ ok: true, importedCount, message: `Verified & synced (${importedCount} new orders imported).` });
  } catch (err) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Store sync failed.' });
  }
});

// Public Store Webhook Receiver (WooCommerce / Shopify / Custom Website) with timing-safe HMAC verification
router.post('/webhooks/store/:businessId/:platform', async (req, res) => {
  try {
    const admin = getSupabaseAdmin();
    const { businessId, platform } = req.params;
    const { data: cfg } = await admin
      .from('store_integrations')
      .select('*')
      .eq('business_id', businessId)
      .eq('platform', platform)
      .eq('is_active', true)
      .maybeSingle();

    if (!cfg) return res.status(404).json({ error: 'Active store integration not found.' });

    const secret = decryptSecret(cfg.webhook_secret_encrypted || '');
    const rawBody = (req as unknown as { rawBody?: Buffer }).rawBody || Buffer.from(JSON.stringify(req.body || {}));
    const wcSig = req.headers['x-wc-webhook-signature'] as string | undefined;
    const shopifySig = req.headers['x-shopify-hmac-sha256'] as string | undefined;
    const customSecret = req.headers['x-bexpar-webhook-secret'] as string | undefined;

    if (!secret) return res.status(401).json({ error: 'Webhook secret not configured.' });

    let verified = false;
    const providedHmac = wcSig || shopifySig;
    if (providedHmac) {
      const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('base64');
      const a = Buffer.from(providedHmac);
      const b = Buffer.from(expected);
      verified = a.length === b.length && crypto.timingSafeEqual(a, b);
    } else if (customSecret) {
      const a = Buffer.from(customSecret);
      const b = Buffer.from(secret);
      verified = a.length === b.length && crypto.timingSafeEqual(a, b);
    }

    if (!verified) return res.status(401).json({ error: 'Invalid webhook signature or secret.' });

    const body = req.body as Record<string, unknown>;
    const billing = (body.billing || body.shipping_address || {}) as Record<string, string>;
    const customerName = String(body.customer_name || billing.name || `${billing.first_name || ''} ${billing.last_name || ''}`.trim() || 'Website Customer');
    const customerPhone = String(body.customer_phone || billing.phone || '01000000000');
    const customerAddress = String(body.customer_address || billing.address_1 || billing.address1 || 'Website Checkout');
    const totalAmount = Number(body.total_amount || body.total || body.total_price || 0);
    const risk = await evaluateOrderRisk({ businessId, customerPhone, totalAmount });
    const orderNumber = `${platform === 'woocommerce' ? 'WC' : platform === 'shopify' ? 'SH' : 'WEB'}-${Date.now().toString().slice(-6)}`;

    const { data: order, error } = await admin
      .from('orders')
      .insert({
        business_id: businessId,
        order_number: orderNumber,
        customer_name: customerName,
        customer_phone: customerPhone,
        customer_address: customerAddress,
        district: String(billing.city || ''),
        subtotal: totalAmount,
        total_amount: totalAmount,
        order_status: 'new',
        order_source: platform === 'custom_website' ? 'website' : platform,
        risk_level: risk.riskLevel,
        risk_reasons: risk.reasons,
        is_duplicate: risk.isDuplicate,
      })
      .select('*')
      .single();

    if (error) return res.status(400).json({ error: error.message });

    await createNotification({
      businessId,
      title: `New ${platform} Order ${orderNumber}`,
      body: `${customerName} placed an order of ৳${totalAmount}`,
      type: 'success',
      link: 'orders',
    });
    broadcastToBusiness(businessId, 'order:created', order);
    return res.status(201).json({ received: true, orderId: order.id, orderNumber });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Webhook failed.' });
  }
});

// ==================== LANDING PAGE BUILDER ====================

router.get('/businesses/:businessId/landing-pages', requireAuth, requireBusinessAccess('settings'), requireFeature('landing_builder'), async (req: AuthedRequest, res) => {
  try {
    const admin = getSupabaseAdmin();
    const { data, error } = await admin
      .from('landing_pages')
      .select('*, product:products(id, name, regular_price, discount_price, primary_image_url)')
      .eq('business_id', req.businessId!)
      .order('created_at', { ascending: false });
    if (error) return res.status(400).json({ error: error.message });
    return res.json({ pages: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load landing pages.' });
  }
});

router.post('/businesses/:businessId/landing-pages', requireAuth, requireBusinessAccess('settings'), requireFeature('landing_builder'), async (req: AuthedRequest, res) => {
  try {
    const admin = getSupabaseAdmin();
    const b = req.body as Record<string, unknown>;
    const title = String(b.title || '').trim();
    if (!title) return res.status(400).json({ error: 'Landing page title is required.' });
    const rawSlug = String(b.slug || title).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `page-${Date.now()}`;
    const slug = `${rawSlug}-${Math.floor(100 + Math.random() * 900)}`;

    const { data, error } = await admin
      .from('landing_pages')
      .insert({
        business_id: req.businessId!,
        slug: b.slug ? String(b.slug).toLowerCase().replace(/[^a-z0-9-]+/g, '-') : slug,
        title,
        template_key: String(b.template_key || 'single_product'),
        custom_domain: String(b.custom_domain || '').trim(),
        product_id: b.product_id || null,
        hero_title: String(b.hero_title || title),
        hero_subtitle: String(b.hero_subtitle || ''),
        cta_text: String(b.cta_text || 'অর্ডার কনফার্ম করুন'),
        price_display: Number(b.price_display || 0),
        discount_price_display: b.discount_price_display ? Number(b.discount_price_display) : null,
        delivery_inside_dhaka: Number(b.delivery_inside_dhaka ?? 60),
        delivery_outside_dhaka: Number(b.delivery_outside_dhaka ?? 120),
        gallery_urls: Array.isArray(b.gallery_urls) ? b.gallery_urls : [],
        sections: Array.isArray(b.sections) ? b.sections : [],
        pixel_id: String(b.pixel_id || '').trim(),
        capi_enabled: b.capi_enabled !== false,
        is_published: b.is_published !== false,
      })
      .select('*')
      .single();

    if (error) return res.status(400).json({ error: error.message });
    return res.status(201).json({ page: data });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create landing page.' });
  }
});

router.patch('/businesses/:businessId/landing-pages/:pageId', requireAuth, requireBusinessAccess('settings'), async (req: AuthedRequest, res) => {
  try {
    const admin = getSupabaseAdmin();
    const b = req.body as Record<string, unknown>;
    const { data, error } = await admin
      .from('landing_pages')
      .update({
        ...(b.title !== undefined ? { title: String(b.title).trim() } : {}),
        ...(b.slug !== undefined ? { slug: String(b.slug).toLowerCase().replace(/[^a-z0-9-]+/g, '-') } : {}),
        ...(b.template_key !== undefined ? { template_key: b.template_key } : {}),
        ...(b.custom_domain !== undefined ? { custom_domain: String(b.custom_domain).trim() } : {}),
        ...(b.product_id !== undefined ? { product_id: b.product_id || null } : {}),
        ...(b.hero_title !== undefined ? { hero_title: b.hero_title } : {}),
        ...(b.hero_subtitle !== undefined ? { hero_subtitle: b.hero_subtitle } : {}),
        ...(b.cta_text !== undefined ? { cta_text: b.cta_text } : {}),
        ...(b.price_display !== undefined ? { price_display: Number(b.price_display) } : {}),
        ...(b.discount_price_display !== undefined ? { discount_price_display: b.discount_price_display ? Number(b.discount_price_display) : null } : {}),
        ...(b.delivery_inside_dhaka !== undefined ? { delivery_inside_dhaka: Number(b.delivery_inside_dhaka) } : {}),
        ...(b.delivery_outside_dhaka !== undefined ? { delivery_outside_dhaka: Number(b.delivery_outside_dhaka) } : {}),
        ...(b.gallery_urls !== undefined ? { gallery_urls: b.gallery_urls } : {}),
        ...(b.sections !== undefined ? { sections: b.sections } : {}),
        ...(b.pixel_id !== undefined ? { pixel_id: b.pixel_id } : {}),
        ...(b.capi_enabled !== undefined ? { capi_enabled: Boolean(b.capi_enabled) } : {}),
        ...(b.is_published !== undefined ? { is_published: Boolean(b.is_published) } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq('id', req.params.pageId)
      .eq('business_id', req.businessId!)
      .select('*')
      .single();

    if (error) return res.status(400).json({ error: error.message });
    return res.json({ page: data });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update landing page.' });
  }
});

router.delete('/businesses/:businessId/landing-pages/:pageId', requireAuth, requireBusinessAccess('settings'), async (req: AuthedRequest, res) => {
  try {
    const admin = getSupabaseAdmin();
    const { error } = await admin.from('landing_pages').delete().eq('id', req.params.pageId).eq('business_id', req.businessId!);
    if (error) return res.status(400).json({ error: error.message });
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Delete failed.' });
  }
});

// Public Landing Page Viewer & Checkout
router.get('/system/public-landing/:slug', async (req, res) => {
  try {
    const admin = getSupabaseAdmin();
    const { data: page } = await admin
      .from('landing_pages')
      .select('*, business:businesses(id, name, phone, address, logo_url, category), product:products(*, images:product_images(*))')
      .eq('slug', req.params.slug)
      .eq('is_published', true)
      .maybeSingle();

    if (!page) return res.status(404).json({ error: 'Landing page not found or unpublished.' });

    await admin.from('landing_pages').update({ views_count: Number(page.views_count || 0) + 1 }).eq('id', page.id);
    return res.json({ page });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load landing page.' });
  }
});

router.post('/system/public-landing/:slug/orders', async (req, res) => {
  try {
    const admin = getSupabaseAdmin();
    const { data: page } = await admin
      .from('landing_pages')
      .select('*, business:businesses(id, name, owner_id)')
      .eq('slug', req.params.slug)
      .eq('is_published', true)
      .maybeSingle();

    if (!page) return res.status(404).json({ error: 'Landing page not found.' });

    const { customer_name, customer_phone, customer_address, district, thana, quantity, variant_color, variant_size, delivery_zone, notes } = req.body as {
      customer_name?: string;
      customer_phone?: string;
      customer_address?: string;
      district?: string;
      thana?: string;
      quantity?: number;
      variant_color?: string;
      variant_size?: string;
      delivery_zone?: 'inside_dhaka' | 'outside_dhaka';
      notes?: string;
    };

    if (!customer_name?.trim() || !customer_phone?.trim() || !customer_address?.trim()) {
      return res.status(400).json({ error: 'আপনার নাম, মোবাইল নম্বর এবং ঠিকানা দিন।' });
    }

    const qty = Math.max(1, Number(quantity || 1));
    const unitPrice = Number(page.discount_price_display ?? page.price_display ?? 0);
    const deliveryCharge = delivery_zone === 'outside_dhaka' ? Number(page.delivery_outside_dhaka ?? 120) : Number(page.delivery_inside_dhaka ?? 60);
    const subtotal = unitPrice * qty;
    const totalAmount = subtotal + deliveryCharge;
    const businessId = page.business_id;

    let customerId: string | null = null;
    const { data: existingCust } = await admin.from('customers').select('id, total_orders, total_spent').eq('business_id', businessId).eq('phone', customer_phone.trim()).maybeSingle();
    if (existingCust) customerId = existingCust.id;
    else {
      const { data: newCust } = await admin.from('customers').insert({ business_id: businessId, name: customer_name.trim(), phone: customer_phone.trim(), address: customer_address.trim() }).select('id').single();
      customerId = newCust?.id || null;
    }

    const risk = await evaluateOrderRisk({ businessId, customerPhone: customer_phone.trim(), totalAmount });
    const orderNumber = `LP-${Date.now().toString().slice(-6)}`;

    const { data: order, error } = await admin
      .from('orders')
      .insert({
        business_id: businessId,
        order_number: orderNumber,
        customer_id: customerId,
        customer_name: customer_name.trim(),
        customer_phone: customer_phone.trim(),
        customer_address: customer_address.trim(),
        district: (district || '').trim(),
        thana: (thana || '').trim(),
        subtotal,
        delivery_charge: deliveryCharge,
        total_amount: totalAmount,
        payment_method: 'cod',
        payment_status: 'unpaid',
        order_status: 'new',
        order_source: 'landing_page',
        risk_level: risk.riskLevel,
        risk_reasons: risk.reasons,
        is_duplicate: risk.isDuplicate,
        notes: notes || `Landing Page: ${page.title}`,
      })
      .select('*')
      .single();

    if (error) return res.status(400).json({ error: error.message });

    await admin.from('order_items').insert({
      business_id: businessId,
      order_id: order.id,
      product_id: page.product_id || null,
      product_name: page.hero_title || page.title,
      variant_color: variant_color || '',
      variant_size: variant_size || '',
      quantity: qty,
      unit_price: unitPrice,
      total_price: subtotal,
    });

    await Promise.all([
      admin.from('landing_pages').update({ orders_count: Number(page.orders_count || 0) + 1 }).eq('id', page.id),
      admin.from('order_status_history').insert({ business_id: businessId, order_id: order.id, old_status: '', new_status: 'new', note: `Order from landing page /p/${page.slug}` }),
      createNotification({
        businessId,
        userId: (page.business as { owner_id?: string } | null)?.owner_id,
        title: `নতুন ল্যান্ডিং পেজ অর্ডার ${orderNumber}`,
        body: `${customer_name.trim()} ৳${totalAmount} অর্ডার করেছেন`,
        type: 'success',
        link: 'orders',
      }),
    ]);

    if (page.capi_enabled) {
      void sendMetaCapiEvent({
        businessId,
        eventName: 'Purchase',
        eventId: `lp_${order.id}`,
        orderId: order.id,
        value: totalAmount,
        customerPhone: customer_phone.trim(),
      });
    }

    void triggerOrderEventSms({
      businessId,
      orderId: order.id,
      eventKey: 'order_received',
      customerPhone: customer_phone.trim(),
      vars: {
        customer_name: customer_name.trim(),
        order_number: orderNumber,
        total_amount: totalAmount,
        status: 'new',
        business_name: (page.business as { name?: string } | null)?.name || 'BeXpar Store',
      },
    });

    broadcastToBusiness(businessId, 'order:created', order);
    return res.status(201).json({ order });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Landing order failed.' });
  }
});

// ==================== MERCHANT SUPPORT TICKETS ====================

router.get('/businesses/:businessId/support-tickets', requireAuth, requireBusinessAccess(), async (req: AuthedRequest, res) => {
  try {
    const admin = getSupabaseAdmin();
    const { data, error } = await admin
      .from('support_tickets')
      .select('*')
      .eq('business_id', req.businessId!)
      .order('created_at', { ascending: false });
    if (error) return res.status(400).json({ error: error.message });
    return res.json({ tickets: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load tickets.' });
  }
});

router.post('/businesses/:businessId/support-tickets', requireAuth, requireBusinessAccess(), async (req: AuthedRequest, res) => {
  try {
    const admin = getSupabaseAdmin();
    const { subject, message, category, priority } = req.body as Record<string, string>;
    if (!subject?.trim() || !message?.trim()) {
      return res.status(400).json({ error: 'Subject and message are required.' });
    }
    const { data, error } = await admin
      .from('support_tickets')
      .insert({
        business_id: req.businessId!,
        user_id: req.user!.id,
        subject: subject.trim(),
        message: message.trim(),
        category: (category || 'general').trim(),
        priority: ['low', 'normal', 'high', 'urgent'].includes(priority || '') ? priority : 'normal',
      })
      .select('*')
      .single();
    if (error) return res.status(400).json({ error: error.message });
    return res.status(201).json({ ticket: data });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to submit support ticket.' });
  }
});

export default router;
