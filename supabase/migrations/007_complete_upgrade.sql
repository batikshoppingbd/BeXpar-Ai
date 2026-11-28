-- BeXpar Ai Complete Upgrade Migration (007)
-- Idempotent upgrade: Order lifecycle, Inventory/Suppliers, Accounting, RedX/Carrybee,
-- Groq AI, WooCommerce/Shopify/Custom Store API, SMS Automation, AI Voice Verification,
-- Landing Page Builder, Granular Staff Roles, and Merchant Support Tickets.

-- 1. Subscription Plans: add monthly order quota
ALTER TABLE subscription_plans
  ADD COLUMN IF NOT EXISTS max_orders INTEGER NOT NULL DEFAULT 1000;

UPDATE subscription_plans SET max_orders = 100 WHERE slug = 'free' AND max_orders = 1000;
UPDATE subscription_plans SET max_orders = 1500 WHERE slug = 'starter' AND max_orders = 1000;
UPDATE subscription_plans SET max_orders = 10000 WHERE slug = 'growth' AND max_orders = 1000;
UPDATE subscription_plans SET max_orders = 100000 WHERE slug = 'enterprise' AND max_orders = 1000;

-- 2. Orders upgrades: status ('new'), sources ('website','woocommerce','shopify','landing_page'), extra fields
DO $$
DECLARE
  c_name TEXT;
BEGIN
  FOR c_name IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'orders'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) ILIKE '%order_status%'
  LOOP
    EXECUTE format('ALTER TABLE orders DROP CONSTRAINT IF EXISTS %I', c_name);
  END LOOP;

  FOR c_name IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'orders'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) ILIKE '%order_source%'
  LOOP
    EXECUTE format('ALTER TABLE orders DROP CONSTRAINT IF EXISTS %I', c_name);
  END LOOP;
END $$;

ALTER TABLE orders
  ADD CONSTRAINT orders_order_status_check
  CHECK (order_status IN ('new', 'pending', 'confirmed', 'processing', 'ready_to_ship', 'shipped', 'delivered', 'cancelled', 'returned', 'refunded'));

ALTER TABLE orders
  ADD CONSTRAINT orders_order_source_check
  CHECK (order_source IN ('facebook', 'instagram', 'whatsapp', 'manual', 'ai_agent', 'website', 'woocommerce', 'shopify', 'landing_page'));

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS alt_phone TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS district TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS thana TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS advance_payment NUMERIC(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS assigned_staff_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS is_duplicate BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_orders_biz_phone ON orders(business_id, customer_phone);
CREATE INDEX IF NOT EXISTS idx_orders_biz_status_created ON orders(business_id, order_status, created_at DESC);

-- 3. Customers CRM: Blacklist support
ALTER TABLE customers
  ADD COLUMN IF NOT EXISTS is_blacklisted BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS blacklist_reason TEXT DEFAULT '';

-- 4. Product Categories table (ensure present)
CREATE TABLE IF NOT EXISTS product_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  slug TEXT DEFAULT '',
  description TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(business_id, name)
);

-- 5. Courier Accounts: extend to RedX and Carrybee + custom api_url/area fields
DO $$
DECLARE
  c_name TEXT;
BEGIN
  FOR c_name IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'courier_accounts'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) ILIKE '%provider%'
  LOOP
    EXECUTE format('ALTER TABLE courier_accounts DROP CONSTRAINT IF EXISTS %I', c_name);
  END LOOP;
END $$;

ALTER TABLE courier_accounts
  ADD CONSTRAINT courier_accounts_provider_check
  CHECK (provider IN ('steadfast', 'pathao', 'redx', 'carrybee'));

ALTER TABLE courier_accounts
  ADD COLUMN IF NOT EXISTS api_url TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS extra_config JSONB DEFAULT '{}'::jsonb;

-- 6. AI Providers: add Groq support + seed Groq provider & models
DO $$
DECLARE
  c_name TEXT;
BEGIN
  FOR c_name IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'ai_providers'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) ILIKE '%provider_type%'
  LOOP
    EXECUTE format('ALTER TABLE ai_providers DROP CONSTRAINT IF EXISTS %I', c_name);
  END LOOP;
END $$;

ALTER TABLE ai_providers
  ADD CONSTRAINT ai_providers_provider_type_check
  CHECK (provider_type IN ('gemini', 'openai', 'deepseek', 'groq', 'custom'));

INSERT INTO ai_providers (slug, name, provider_type, base_url, is_active, priority)
VALUES ('groq', 'Groq Cloud (Llama 3)', 'groq', 'https://api.groq.com/openai/v1', FALSE, 4)
ON CONFLICT (slug) DO NOTHING;

DO $$
DECLARE
  v_groq_id UUID;
BEGIN
  SELECT id INTO v_groq_id FROM ai_providers WHERE slug = 'groq' LIMIT 1;
  IF v_groq_id IS NOT NULL THEN
    INSERT INTO ai_models (provider_id, model_id, display_name, is_active, is_default, is_fallback, priority, input_cost_per_1m, output_cost_per_1m, coins_per_usd, max_tokens, min_plan_slug)
    VALUES
      (v_groq_id, 'llama-3.3-70b-versatile', 'Groq Llama 3.3 70B (Ultra Fast)', TRUE, FALSE, TRUE, 5, 0.59, 0.79, 1000, 2048, 'free'),
      (v_groq_id, 'llama-3.1-8b-instant', 'Groq Llama 3.1 8B Instant', TRUE, FALSE, TRUE, 6, 0.05, 0.08, 1000, 2048, 'free')
    ON CONFLICT (provider_id, model_id) DO NOTHING;
  END IF;
END $$;

-- 7. Business Members: expand role check to Manager & Moderator
DO $$
DECLARE
  c_name TEXT;
BEGIN
  FOR c_name IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'business_members'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) ILIKE '%role%'
  LOOP
    EXECUTE format('ALTER TABLE business_members DROP CONSTRAINT IF EXISTS %I', c_name);
  END LOOP;
END $$;

ALTER TABLE business_members
  ADD CONSTRAINT business_members_role_check
  CHECK (role IN ('business_owner', 'business_admin', 'manager', 'moderator', 'business_staff', 'support_staff'));

-- 8. Suppliers & Inventory Management Tables
CREATE TABLE IF NOT EXISTS suppliers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  phone TEXT DEFAULT '',
  email TEXT DEFAULT '',
  company TEXT DEFAULT '',
  address TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS inventory_purchases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  supplier_id UUID REFERENCES suppliers(id) ON DELETE SET NULL,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_cost NUMERIC(12, 2) NOT NULL DEFAULT 0,
  total_cost NUMERIC(12, 2) NOT NULL DEFAULT 0,
  paid_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  due_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  invoice_ref TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  purchase_date DATE NOT NULL DEFAULT CURRENT_DATE,
  created_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS inventory_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  movement_type TEXT NOT NULL CHECK (movement_type IN ('purchase', 'sale', 'return', 'damage', 'adjustment')),
  quantity_change INTEGER NOT NULL,
  stock_before INTEGER NOT NULL DEFAULT 0,
  stock_after INTEGER NOT NULL DEFAULT 0,
  reference_type TEXT DEFAULT '',
  reference_id TEXT DEFAULT '',
  note TEXT DEFAULT '',
  created_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_inventory_movements_biz ON inventory_movements(business_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_inventory_purchases_biz ON inventory_purchases(business_id, created_at DESC);

-- 9. Accounting & Expense Management
CREATE TABLE IF NOT EXISTS accounting_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  entry_type TEXT NOT NULL CHECK (entry_type IN ('income', 'expense')),
  category TEXT NOT NULL DEFAULT 'general',
  title TEXT NOT NULL,
  amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  paid_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  payment_status TEXT NOT NULL DEFAULT 'paid' CHECK (payment_status IN ('paid', 'partial', 'due')),
  payment_method TEXT DEFAULT 'cash',
  reference_type TEXT DEFAULT '',
  reference_id TEXT DEFAULT '',
  order_id UUID REFERENCES orders(id) ON DELETE SET NULL,
  entry_date DATE NOT NULL DEFAULT CURRENT_DATE,
  notes TEXT DEFAULT '',
  created_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_accounting_entries_biz_date ON accounting_entries(business_id, entry_date DESC);

-- 10. Website & Store Integrations (WooCommerce / Shopify / Custom API)
CREATE TABLE IF NOT EXISTS store_integrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('woocommerce', 'shopify', 'custom_website')),
  store_name TEXT DEFAULT '',
  store_url TEXT DEFAULT '',
  consumer_key_encrypted TEXT DEFAULT '',
  consumer_secret_encrypted TEXT DEFAULT '',
  webhook_secret_encrypted TEXT DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sync_orders BOOLEAN NOT NULL DEFAULT TRUE,
  sync_products BOOLEAN NOT NULL DEFAULT FALSE,
  last_synced_at TIMESTAMPTZ,
  metadata JSONB DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(business_id, platform)
);

-- 11. SMS Automation System
CREATE TABLE IF NOT EXISTS sms_configs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE UNIQUE,
  provider TEXT NOT NULL DEFAULT 'bulksmsbd' CHECK (provider IN ('sslwireless', 'bulksmsbd', 'greenweb', 'twilio', 'custom_http')),
  sender_id TEXT DEFAULT '',
  api_url TEXT DEFAULT '',
  api_key_encrypted TEXT DEFAULT '',
  api_secret_encrypted TEXT DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  auto_send_on_order BOOLEAN NOT NULL DEFAULT TRUE,
  balance_cache TEXT DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sms_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  event_key TEXT NOT NULL CHECK (event_key IN ('order_received', 'confirmed', 'shipped', 'delivered', 'cancelled', 'custom')),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(business_id, event_key)
);

CREATE TABLE IF NOT EXISTS sms_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  order_id UUID REFERENCES orders(id) ON DELETE SET NULL,
  recipient_phone TEXT NOT NULL,
  event_key TEXT DEFAULT 'custom',
  message_body TEXT NOT NULL,
  provider TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'sent',
  provider_response TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sms_logs_biz ON sms_logs(business_id, created_at DESC);

-- 12. AI Voice Call Order Verification
CREATE TABLE IF NOT EXISTS voice_call_configs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE UNIQUE,
  provider TEXT NOT NULL DEFAULT 'twilio' CHECK (provider IN ('twilio', 'custom_webhook')),
  caller_id TEXT DEFAULT '',
  api_url TEXT DEFAULT '',
  account_sid TEXT DEFAULT '',
  auth_token_encrypted TEXT DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  auto_call_new_orders BOOLEAN NOT NULL DEFAULT FALSE,
  max_retries INTEGER NOT NULL DEFAULT 2,
  call_language TEXT NOT NULL DEFAULT 'bn' CHECK (call_language IN ('bn', 'en')),
  script_template TEXT DEFAULT 'আসসালামু আলাইকুম, {business_name} থেকে বলছি। আপনার অর্ডার নম্বর {order_number}, মোট {total_amount} টাকা কনফার্ম করতে ১ চাপুন, বাতিল করতে ২ চাপুন।',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS voice_call_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  order_id UUID REFERENCES orders(id) ON DELETE SET NULL,
  recipient_phone TEXT NOT NULL,
  provider TEXT DEFAULT 'twilio',
  call_sid TEXT DEFAULT '',
  attempt_number INTEGER NOT NULL DEFAULT 1,
  call_status TEXT NOT NULL DEFAULT 'initiated',
  customer_response TEXT NOT NULL DEFAULT 'pending' CHECK (customer_response IN ('pending', 'confirmed', 'cancelled', 'no_answer', 'busy')),
  dtmf_digit TEXT DEFAULT '',
  transcript TEXT DEFAULT '',
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_voice_call_logs_biz ON voice_call_logs(business_id, created_at DESC);

-- 13. Landing Page Builder
CREATE TABLE IF NOT EXISTS landing_pages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  template_key TEXT NOT NULL DEFAULT 'single_product',
  custom_domain TEXT DEFAULT '',
  product_id UUID REFERENCES products(id) ON DELETE SET NULL,
  hero_title TEXT NOT NULL DEFAULT '',
  hero_subtitle TEXT DEFAULT '',
  cta_text TEXT DEFAULT 'অর্ডার কনফার্ম করুন',
  price_display NUMERIC(12, 2) NOT NULL DEFAULT 0,
  discount_price_display NUMERIC(12, 2),
  delivery_inside_dhaka NUMERIC(12, 2) NOT NULL DEFAULT 60,
  delivery_outside_dhaka NUMERIC(12, 2) NOT NULL DEFAULT 120,
  gallery_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
  sections JSONB NOT NULL DEFAULT '[]'::jsonb,
  pixel_id TEXT DEFAULT '',
  capi_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  is_published BOOLEAN NOT NULL DEFAULT TRUE,
  views_count INTEGER NOT NULL DEFAULT 0,
  orders_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_landing_pages_biz ON landing_pages(business_id, created_at DESC);

-- 14. Merchant Support Tickets
CREATE TABLE IF NOT EXISTS support_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  user_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  subject TEXT NOT NULL,
  message TEXT NOT NULL,
  category TEXT DEFAULT 'general',
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved', 'closed')),
  admin_reply TEXT DEFAULT '',
  replied_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_support_tickets_status ON support_tickets(status, created_at DESC);

-- 15. Seed New Feature Flags (enabled & available by default so existing workspaces stay unlocked)
INSERT INTO feature_flags (key, name, description, is_enabled, min_plan_slug) VALUES
  ('inventory', 'Inventory & Suppliers', 'Suppliers, stock purchases, and stock movement ledger', TRUE, 'free'),
  ('accounting', 'Accounting & Expenses', 'Income, expense, due tracking, and net profit summary', TRUE, 'free'),
  ('sms_automation', 'SMS Automation', 'Automated SMS notifications for order updates', TRUE, 'free'),
  ('voice_verification', 'AI Voice Call Verification', 'Automated Bangla/English voice calls for COD verification', TRUE, 'free'),
  ('store_integrations', 'Website & Store Integrations', 'WooCommerce, Shopify, and Custom API order syncing', TRUE, 'free'),
  ('landing_builder', 'Landing Page Builder', 'High-converting single product landing pages', TRUE, 'free')
ON CONFLICT (key) DO NOTHING;

-- 16. Row Level Security Policies & Role Grants
ALTER TABLE product_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE accounting_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE store_integrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE sms_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE sms_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE sms_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE voice_call_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE voice_call_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE landing_pages ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_tickets ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'product_categories',
    'suppliers',
    'inventory_purchases',
    'inventory_movements',
    'accounting_entries',
    'store_integrations',
    'sms_configs',
    'sms_templates',
    'sms_logs',
    'voice_call_configs',
    'voice_call_logs',
    'landing_pages',
    'support_tickets'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "biz_isolation_%s" ON %I', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY "biz_isolation_%s" ON %I FOR ALL USING (business_id IN (SELECT public.user_business_ids()) OR public.is_super_admin()) WITH CHECK (business_id IN (SELECT public.user_business_ids()) OR public.is_super_admin())',
      tbl,
      tbl
    );
  END LOOP;
END $$;

GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;
