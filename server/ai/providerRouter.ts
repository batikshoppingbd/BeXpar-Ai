import { GoogleGenAI, Type } from '@google/genai';
import { decryptSecret, getSupabaseAdmin } from '../config/supabaseConfig.ts';
import { assertSafeOutboundUrl } from '../services/urlSafety.ts';

export type AiProviderType = 'gemini' | 'openai' | 'deepseek' | 'groq' | 'custom';

export interface AiModelConfig {
  id: string;
  provider_id: string;
  model_id: string;
  display_name: string;
  is_active: boolean;
  is_default: boolean;
  is_fallback: boolean;
  priority: number;
  input_cost_per_1m: number;
  output_cost_per_1m: number;
  coins_per_usd: number;
  max_tokens: number;
  min_plan_slug: string;
  provider: {
    id: string;
    slug: string;
    name: string;
    provider_type: AiProviderType;
    base_url: string;
    api_key_encrypted: string;
    is_active: boolean;
  };
}

export interface AiGenerationResult {
  text: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  providerSlug: string;
  modelId: string;
  providerCostUsd: number;
  coinsRequired: number;
}

const DEFAULT_PROVIDER_ROWS = [
  { slug: 'gemini', name: 'Google Gemini', provider_type: 'gemini', base_url: '', is_active: true, priority: 1 },
  {
    slug: 'openai',
    name: 'OpenAI GPT',
    provider_type: 'openai',
    base_url: 'https://api.openai.com/v1',
    is_active: false,
    priority: 2,
  },
  {
    slug: 'deepseek',
    name: 'DeepSeek AI',
    provider_type: 'deepseek',
    base_url: 'https://api.deepseek.com/v1',
    is_active: false,
    priority: 3,
  },
  {
    slug: 'groq',
    name: 'Groq Cloud (Llama 3)',
    provider_type: 'groq',
    base_url: 'https://api.groq.com/openai/v1',
    is_active: false,
    priority: 4,
  },
] as const;

const DEFAULT_MODEL_BY_TYPE: Record<
  AiProviderType,
  Array<{
    model_id: string;
    display_name: string;
    is_default: boolean;
    is_fallback: boolean;
    priority: number;
    input_cost_per_1m: number;
    output_cost_per_1m: number;
    max_tokens: number;
  }>
> = {
  gemini: [
    {
      model_id: 'gemini-3.8-flash',
      display_name: 'Gemini 3.8 Flash (Fast & Free-Tier)',
      is_default: true,
      is_fallback: false,
      priority: 1,
      input_cost_per_1m: 0.15,
      output_cost_per_1m: 0.6,
      max_tokens: 2048,
    },
    {
      model_id: 'gemini-4-hydrogen',
      display_name: 'Gemini 4 Hydrogen (Bilingual Sales)',
      is_default: false,
      is_fallback: true,
      priority: 2,
      input_cost_per_1m: 0.15,
      output_cost_per_1m: 0.6,
      max_tokens: 2048,
    },
    {
      model_id: 'gemini-3.1-flash-lite',
      display_name: 'Gemini 3.1 Flash Lite (Economy)',
      is_default: false,
      is_fallback: true,
      priority: 3,
      input_cost_per_1m: 0.08,
      output_cost_per_1m: 0.3,
      max_tokens: 2048,
    },
  ],
  openai: [
    {
      model_id: 'gpt-4o-mini',
      display_name: 'GPT-4o Mini',
      is_default: false,
      is_fallback: false,
      priority: 3,
      input_cost_per_1m: 0.15,
      output_cost_per_1m: 0.6,
      max_tokens: 2048,
    },
  ],
  deepseek: [
    {
      model_id: 'deepseek-chat',
      display_name: 'DeepSeek V3 Chat',
      is_default: false,
      is_fallback: false,
      priority: 4,
      input_cost_per_1m: 0.27,
      output_cost_per_1m: 1.1,
      max_tokens: 2048,
    },
  ],
  groq: [
    {
      model_id: 'llama-3.3-70b-versatile',
      display_name: 'Groq Llama 3.3 70B (Ultra Fast)',
      is_default: false,
      is_fallback: true,
      priority: 5,
      input_cost_per_1m: 0.59,
      output_cost_per_1m: 0.79,
      max_tokens: 2048,
    },
    {
      model_id: 'llama-3.1-8b-instant',
      display_name: 'Groq Llama 3.1 8B Instant',
      is_default: false,
      is_fallback: true,
      priority: 6,
      input_cost_per_1m: 0.05,
      output_cost_per_1m: 0.08,
      max_tokens: 2048,
    },
  ],
  custom: [],
};

export async function ensureDefaultAiProvidersAndModels(): Promise<void> {
  const admin = getSupabaseAdmin();
  const { data: existingProviders } = await admin.from('ai_providers').select('id, slug, provider_type, is_active');
  let providers = existingProviders || [];

  if (providers.length === 0) {
    await admin.from('ai_providers').upsert([...DEFAULT_PROVIDER_ROWS], { onConflict: 'slug', ignoreDuplicates: true });
    const refreshed = await admin.from('ai_providers').select('id, slug, provider_type, is_active');
    providers = refreshed.data || [];
  } else if (!providers.some((p) => p.slug === 'groq')) {
    const groqRow = DEFAULT_PROVIDER_ROWS.find((r) => r.slug === 'groq');
    if (groqRow) {
      try {
        await admin.from('ai_providers').upsert([groqRow], { onConflict: 'slug', ignoreDuplicates: true });
      } catch {
        // Ignore duplicate or pre-migration error
      }
      const refreshed = await admin.from('ai_providers').select('id, slug, provider_type, is_active');
      if (refreshed.data) providers = refreshed.data;
    }
  }

  const { data: existingModels } = await admin.from('ai_models').select('id, provider_id, model_id, is_default');
  const models = existingModels || [];

  // Auto-seed default models if table is empty OR if Gemini only has legacy non-public model IDs
  const hasAnyDefault = models.some((m) => m.is_default);
  if (models.length === 0) {
    const toInsert: Array<Record<string, unknown>> = [];
    for (const p of providers) {
      const pType = p.provider_type as AiProviderType;
      const templates = DEFAULT_MODEL_BY_TYPE[pType] || [];
      for (const tpl of templates) {
        toInsert.push({
          provider_id: p.id,
          model_id: tpl.model_id,
          display_name: tpl.display_name,
          is_active: true,
          is_default: tpl.is_default && !hasAnyDefault,
          is_fallback: tpl.is_fallback,
          priority: tpl.priority,
          input_cost_per_1m: tpl.input_cost_per_1m,
          output_cost_per_1m: tpl.output_cost_per_1m,
          coins_per_usd: 1000,
          max_tokens: tpl.max_tokens,
          min_plan_slug: 'free',
        });
      }
    }
    if (toInsert.length > 0) {
      await admin.from('ai_models').upsert(toInsert, { onConflict: 'provider_id,model_id', ignoreDuplicates: true });
    }
  } else {
    // Auto-migrate retired Gemini models (1.5 / 2.0 / 2.5) to active models (gemini-3.8-flash / gemini-4-hydrogen)
    const retiredGeminiIds = new Set([
      'gemini-2.5-flash',
      'gemini-2.5-pro',
      'gemini-2.0-flash',
      'gemini-2.0-pro',
      'gemini-2.0-flash-thinking',
      'gemini-1.5-flash',
      'gemini-1.5-pro',
      'gemini-pro',
    ]);
    const geminiProv = providers.find((p) => p.provider_type === 'gemini');
    if (geminiProv) {
      const geminiModels = models.filter((m) => m.provider_id === geminiProv.id);
      const onlyRetiredOrEmpty =
        geminiModels.length === 0 || geminiModels.every((m) => retiredGeminiIds.has(String(m.model_id)));
      const hasRetiredDefault = geminiModels.some(
        (m) => m.is_default && retiredGeminiIds.has(String(m.model_id))
      );

      if (onlyRetiredOrEmpty || hasRetiredDefault) {
        const primaryTpl = DEFAULT_MODEL_BY_TYPE.gemini[0];
        const fallbackTpl = DEFAULT_MODEL_BY_TYPE.gemini[1];
        const liteTpl = DEFAULT_MODEL_BY_TYPE.gemini[2];

        for (const retiredId of retiredGeminiIds) {
          if (geminiModels.some((m) => String(m.model_id) === retiredId)) {
            await admin
              .from('ai_models')
              .update({ is_active: false, is_default: false, is_fallback: false })
              .eq('provider_id', geminiProv.id)
              .eq('model_id', retiredId);
          }
        }

        const anyOtherDefault = models.some(
          (m) => m.is_default && m.provider_id !== geminiProv.id
        );

        await admin.from('ai_models').upsert(
          [
            {
              provider_id: geminiProv.id,
              model_id: primaryTpl.model_id,
              display_name: primaryTpl.display_name,
              is_active: true,
              is_default: !anyOtherDefault || hasRetiredDefault || !hasAnyDefault,
              is_fallback: false,
              priority: primaryTpl.priority,
              input_cost_per_1m: primaryTpl.input_cost_per_1m,
              output_cost_per_1m: primaryTpl.output_cost_per_1m,
              coins_per_usd: 1000,
              max_tokens: primaryTpl.max_tokens,
              min_plan_slug: 'free',
            },
            {
              provider_id: geminiProv.id,
              model_id: fallbackTpl.model_id,
              display_name: fallbackTpl.display_name,
              is_active: true,
              is_default: false,
              is_fallback: true,
              priority: fallbackTpl.priority,
              input_cost_per_1m: fallbackTpl.input_cost_per_1m,
              output_cost_per_1m: fallbackTpl.output_cost_per_1m,
              coins_per_usd: 1000,
              max_tokens: fallbackTpl.max_tokens,
              min_plan_slug: 'free',
            },
            {
              provider_id: geminiProv.id,
              model_id: liteTpl.model_id,
              display_name: liteTpl.display_name,
              is_active: true,
              is_default: false,
              is_fallback: true,
              priority: liteTpl.priority,
              input_cost_per_1m: liteTpl.input_cost_per_1m,
              output_cost_per_1m: liteTpl.output_cost_per_1m,
              coins_per_usd: 1000,
              max_tokens: liteTpl.max_tokens,
              min_plan_slug: 'free',
            },
          ],
          { onConflict: 'provider_id,model_id' }
        );
      }
    }
  }
}

export async function ensureDefaultModelForProvider(provider: {
  id: string;
  provider_type: AiProviderType;
  name: string;
}): Promise<void> {
  const admin = getSupabaseAdmin();
  const { data: existingForProv } = await admin.from('ai_models').select('id').eq('provider_id', provider.id).limit(1);
  if (existingForProv && existingForProv.length > 0) return;

  const { data: anyDefault } = await admin.from('ai_models').select('id').eq('is_default', true).limit(1);
  const templates = DEFAULT_MODEL_BY_TYPE[provider.provider_type] || [];
  if (templates.length === 0) return;

  const first = templates[0];
  await admin.from('ai_models').upsert(
    {
      provider_id: provider.id,
      model_id: first.model_id,
      display_name: first.display_name,
      is_active: true,
      is_default: !anyDefault || anyDefault.length === 0,
      is_fallback: first.is_fallback,
      priority: first.priority,
      input_cost_per_1m: first.input_cost_per_1m,
      output_cost_per_1m: first.output_cost_per_1m,
      coins_per_usd: 1000,
      max_tokens: first.max_tokens,
      min_plan_slug: 'free',
    },
    { onConflict: 'provider_id,model_id', ignoreDuplicates: true }
  );
}

export async function getOrderedActiveModels(): Promise<AiModelConfig[]> {
  const admin = getSupabaseAdmin();
  const queryModels = async () =>
    admin
      .from('ai_models')
      .select('*, provider:ai_providers!inner(*)')
      .eq('is_active', true)
      .eq('provider.is_active', true)
      .order('is_default', { ascending: false })
      .order('priority', { ascending: true });

  let { data, error } = await queryModels();
  const retiredCheck = new Set(['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash', 'gemini-2.0-pro']);
  const needsAutoHeal =
    !error &&
    (!data ||
      data.length === 0 ||
      data.some((m) => Boolean((m as unknown as AiModelConfig).is_default) && retiredCheck.has(String(m.model_id))));

  if (needsAutoHeal) {
    await ensureDefaultAiProvidersAndModels();
    const retry = await queryModels();
    data = retry.data;
    error = retry.error;
  }

  if (error || !data) return [];
  return data as unknown as AiModelConfig[];
}

function getProviderApiKey(model: AiModelConfig): string {
  const decrypted = decryptSecret(model.provider.api_key_encrypted || '');
  if (decrypted) return decrypted;
  if (model.provider.provider_type === 'gemini') {
    return process.env.GEMINI_API_KEY || '';
  }
  return '';
}

async function callSingleModel(
  model: AiModelConfig,
  params: {
    systemInstruction: string;
    prompt: string;
    expectJson?: boolean;
    overrideApiKey?: string;
    overrideBaseUrl?: string;
  }
): Promise<AiGenerationResult> {
  const apiKey = params.overrideApiKey?.trim() || getProviderApiKey(model);
  if (!apiKey) {
    throw new Error(`No API key configured for provider ${model.provider.name}.`);
  }

  let text = '';
  let inputTokens = 0;
  let outputTokens = 0;

  if (model.provider.provider_type === 'gemini') {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const runGemini = async (withSchema: boolean) =>
      ai.models.generateContent({
        model: model.model_id,
        contents: params.prompt,
        config: {
          systemInstruction: params.systemInstruction,
          ...(withSchema
            ? {
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    reply_text: { type: Type.STRING },
                    intent: { type: Type.STRING },
                    should_handover: { type: Type.BOOLEAN },
                    extracted_order: {
                      type: Type.OBJECT,
                      properties: {
                        ready_to_create: { type: Type.BOOLEAN },
                        customer_name: { type: Type.STRING },
                        customer_phone: { type: Type.STRING },
                        customer_address: { type: Type.STRING },
                        items: {
                          type: Type.ARRAY,
                          items: {
                            type: Type.OBJECT,
                            properties: {
                              product_id: { type: Type.STRING },
                              product_name: { type: Type.STRING },
                              quantity: { type: Type.INTEGER },
                              color: { type: Type.STRING },
                              size: { type: Type.STRING },
                            },
                          },
                        },
                      },
                    },
                  },
                  required: ['reply_text', 'intent', 'should_handover'],
                },
              }
            : {}),
        },
      });

    const callWithRetry = async (fn: () => Promise<{ text?: string; usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number } }>) => {
      let lastErr: unknown;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          return await fn();
        } catch (err) {
          lastErr = err;
          const msg = err instanceof Error ? err.message : String(err);
          const isTransient = /429|RESOURCE_EXHAUSTED|503|UNAVAILABLE|overloaded|rate.?limit/i.test(msg);
          if (!isTransient || attempt === 1) throw err;
          await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
        }
      }
      throw lastErr;
    };

    let response;
    try {
      response = await callWithRetry(() => runGemini(Boolean(params.expectJson)));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isSchemaError = /schema|response_mime_type|responseMimeType|INVALID_ARGUMENT|400/i.test(msg);
      if (params.expectJson && isSchemaError) {
        // Retry without strict responseSchema only if the model rejected JSON schema
        response = await callWithRetry(() => runGemini(false));
      } else {
        throw err;
      }
    }

    text = response.text || '';
    inputTokens = response.usageMetadata?.promptTokenCount || 0;
    outputTokens = response.usageMetadata?.candidatesTokenCount || 0;
  } else {
    // OpenAI / DeepSeek / Groq / Custom OpenAI-compatible API
    const rawBase = params.overrideBaseUrl?.trim() || model.provider.base_url || '';
    const candidateBase =
      rawBase.replace(/\/+$/, '') ||
      (model.provider.provider_type === 'deepseek'
        ? 'https://api.deepseek.com/v1'
        : model.provider.provider_type === 'groq'
        ? 'https://api.groq.com/openai/v1'
        : 'https://api.openai.com/v1');

    const safeBase = (await assertSafeOutboundUrl(candidateBase)).replace(/\/+$/, '');
    const res = await fetch(`${safeBase}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: model.model_id,
        messages: [
          { role: 'system', content: params.systemInstruction },
          { role: 'user', content: params.prompt },
        ],
        max_tokens: model.max_tokens || 2048,
        ...(params.expectJson ? { response_format: { type: 'json_object' } } : {}),
      }),
    });

    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(`${model.provider.name} API error (${res.status}): ${errBody}`);
    }

    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    text = json.choices?.[0]?.message?.content || '';
    inputTokens = json.usage?.prompt_tokens || 0;
    outputTokens = json.usage?.completion_tokens || 0;
  }

  const totalTokens = inputTokens + outputTokens;
  const providerCostUsd =
    (inputTokens * Number(model.input_cost_per_1m)) / 1_000_000 +
    (outputTokens * Number(model.output_cost_per_1m)) / 1_000_000;
  const coinsRequired = Math.max(0.01, Number((providerCostUsd * Number(model.coins_per_usd)).toFixed(4)));

  return {
    text,
    inputTokens,
    outputTokens,
    totalTokens,
    providerSlug: model.provider.slug,
    modelId: model.model_id,
    providerCostUsd,
    coinsRequired,
  };
}

export async function generateWithRouter(params: {
  systemInstruction: string;
  prompt: string;
  expectJson?: boolean;
  preferredModelId?: string;
}): Promise<AiGenerationResult> {
  const models = await getOrderedActiveModels();
  if (models.length === 0) {
    throw new Error('No active AI models configured. Please configure an AI model in Super Admin → AI Management.');
  }

  let ordered = [...models];
  if (params.preferredModelId) {
    const idx = ordered.findIndex((m) => m.model_id === params.preferredModelId);
    if (idx > 0) {
      const [picked] = ordered.splice(idx, 1);
      ordered.unshift(picked);
    }
  }

  // Put models whose provider actually has an API key configured first, then fallbacks
  const withKey = ordered.filter((m) => Boolean(getProviderApiKey(m)));
  const candidates = withKey.length > 0 ? withKey : ordered;

  const defaultAndNormal = candidates.filter((m) => !m.is_fallback);
  const fallbacks = candidates.filter((m) => m.is_fallback);
  const executionQueue = [...defaultAndNormal, ...fallbacks];

  let lastError: Error | null = null;
  for (const candidate of executionQueue) {
    try {
      return await callSingleModel(candidate, params);
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      console.warn(`[AI Router] Model ${candidate.model_id} (${candidate.provider.slug}) failed:`, lastError.message);
    }
  }

  throw lastError || new Error('All configured AI providers failed.');
}

export async function testModelConnection(modelDbId: string): Promise<{ ok: boolean; latencyMs: number; sample?: string; error?: string }> {
  const admin = getSupabaseAdmin();
  const { data: model, error } = await admin
    .from('ai_models')
    .select('*, provider:ai_providers!inner(*)')
    .eq('id', modelDbId)
    .maybeSingle();

  if (error || !model) {
    return { ok: false, latencyMs: 0, error: 'Model not found.' };
  }

  const start = Date.now();
  try {
    const result = await callSingleModel(model as unknown as AiModelConfig, {
      systemInstruction: 'Reply concisely with OK.',
      prompt: 'Health check ping. Reply with OK.',
      expectJson: false,
    });
    return {
      ok: true,
      latencyMs: Date.now() - start,
      sample: result.text.slice(0, 120),
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function testProviderConnection(
  providerDbId: string,
  overrides?: { apiKey?: string; baseUrl?: string; modelId?: string }
): Promise<{ ok: boolean; latencyMs: number; modelId: string; sample?: string; error?: string }> {
  const admin = getSupabaseAdmin();
  const { data: provider, error } = await admin.from('ai_providers').select('*').eq('id', providerDbId).maybeSingle();
  if (error || !provider) {
    return { ok: false, latencyMs: 0, modelId: '', error: 'Provider not found.' };
  }

  const { data: providerModels } = await admin
    .from('ai_models')
    .select('*')
    .eq('provider_id', provider.id)
    .eq('is_active', true)
    .order('is_default', { ascending: false })
    .order('priority', { ascending: true })
    .limit(5);

  const pType = provider.provider_type as AiProviderType;
  const defaultCandidates =
    pType === 'gemini'
      ? ['gemini-3.8-flash', 'gemini-4-hydrogen', 'gemini-3.1-flash-lite']
      : pType === 'deepseek'
      ? ['deepseek-chat']
      : pType === 'groq'
      ? ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant']
      : ['gpt-4o-mini'];

  const retiredGemini = new Set([
    'gemini-2.5-flash',
    'gemini-2.5-pro',
    'gemini-2.0-flash',
    'gemini-2.0-pro',
    'gemini-1.5-flash',
    'gemini-1.5-pro',
  ]);

  const dbActiveIds = (providerModels || [])
    .map((m) => String(m.model_id))
    .filter((id) => pType !== 'gemini' || !retiredGemini.has(id));

  const candidateIds = overrides?.modelId?.trim()
    ? [overrides.modelId.trim()]
    : Array.from(new Set([...dbActiveIds, ...defaultCandidates]));

  const pickedModel = (providerModels || [])[0];
  let lastError = 'Connection test failed.';
  let lastModelId = candidateIds[0] || defaultCandidates[0];
  const start = Date.now();

  for (const modelId of candidateIds) {
    lastModelId = modelId;
    const syntheticModel: AiModelConfig = {
      id: pickedModel?.id || provider.id,
      provider_id: provider.id,
      model_id: modelId,
      display_name: pickedModel?.display_name || modelId,
      is_active: true,
      is_default: true,
      is_fallback: false,
      priority: 1,
      input_cost_per_1m: Number(pickedModel?.input_cost_per_1m ?? 0.15),
      output_cost_per_1m: Number(pickedModel?.output_cost_per_1m ?? 0.6),
      coins_per_usd: Number(pickedModel?.coins_per_usd ?? 1000),
      max_tokens: Number(pickedModel?.max_tokens ?? 256),
      min_plan_slug: 'free',
      provider: {
        id: provider.id,
        slug: provider.slug,
        name: provider.name,
        provider_type: pType,
        base_url: provider.base_url || '',
        api_key_encrypted: provider.api_key_encrypted || '',
        is_active: true,
      },
    };

    try {
      const result = await callSingleModel(syntheticModel, {
        systemInstruction: 'Reply concisely with OK.',
        prompt: 'Health check ping. Reply with OK.',
        expectJson: false,
        overrideApiKey: overrides?.apiKey,
        overrideBaseUrl: overrides?.baseUrl,
      });
      return {
        ok: true,
        latencyMs: Date.now() - start,
        modelId,
        sample: result.text.slice(0, 120),
      };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      const isModelNotFound = /404|NOT_FOUND|no longer available/i.test(lastError);
      if (!isModelNotFound) {
        break;
      }
    }
  }

  return {
    ok: false,
    latencyMs: Date.now() - start,
    modelId: lastModelId,
    error: lastError,
  };
}
