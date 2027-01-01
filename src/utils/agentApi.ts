import type { AgentApiKeys, AgentProviderId } from '../types';

export const AGENT_KEYS_STORAGE_KEY = 'asfitelecom_agent_keys_v1';
export const AGENT_SELECTED_PROVIDER_KEY = 'asfitelecom_agent_provider_v1';
export const AGENT_REPO_SLUG = 'MrFay0/AsfiTelecom';

export interface AgentProviderMeta {
  id: AgentProviderId;
  label: string;
  shortLabel: string;
  baseUrl?: string;
  models: string[];
  keyUrl: string;
  keyHint: string;
}

export const AGENT_PROVIDERS: AgentProviderMeta[] = [
  {
    id: 'gemini',
    label: 'Google AI Studio (Gemini)',
    shortLabel: 'Gemini',
    models: ['gemini-3.8-flash', 'gemini-3.5-flash-lite'],
    keyUrl: 'https://aistudio.google.com/app/apikey',
    keyHint: 'AIza...',
  },
  {
    id: 'groq',
    label: 'Groq (Free Fast Inference)',
    shortLabel: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    models: ['openai/gpt-oss-120b', 'qwen/qwen3-32b'],
    keyUrl: 'https://console.groq.com/keys',
    keyHint: 'gsk_...',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter (:free models)',
    shortLabel: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    models: [
      'meta-llama/llama-3.3-70b-instruct:free',
      'qwen/qwen-2.5-coder-32b-instruct:free',
    ],
    keyUrl: 'https://openrouter.ai/keys',
    keyHint: 'sk-or-...',
  },
  {
    id: 'mistral',
    label: 'Mistral (Free Tier)',
    shortLabel: 'Mistral',
    baseUrl: 'https://api.mistral.ai/v1',
    models: ['mistral-small-latest', 'codestral-latest'],
    keyUrl: 'https://console.mistral.ai/api-keys',
    keyHint: 'API key...',
  },
];

export const EMPTY_AGENT_KEYS: AgentApiKeys = {
  gemini: '',
  groq: '',
  openrouter: '',
  mistral: '',
};

export const SAFE_TARGET_FILES: string[] = [
  'index.html',
  'src/App.tsx',
  'src/index.css',
  'src/components/Navbar.tsx',
  'src/components/CartDrawer.tsx',
  'src/components/PWAInstallButton.tsx',
  'src/components/OfflineIndicator.tsx',
  'src/components/marketplace/HomePage.tsx',
  'src/components/marketplace/ShopPage.tsx',
  'src/components/marketplace/ProductCard.tsx',
  'src/components/marketplace/ProductDetailModal.tsx',
  'src/components/marketplace/OffersPage.tsx',
  'src/components/marketplace/RepairsLocationPage.tsx',
  'src/components/marketplace/ProfilePage.tsx',
  'src/components/marketplace/CompareModal.tsx',
  'src/i18n/translations.ts',
];

export function loadAgentApiKeys(): AgentApiKeys {
  try {
    const raw = localStorage.getItem(AGENT_KEYS_STORAGE_KEY);
    if (!raw) return { ...EMPTY_AGENT_KEYS };
    const parsed = JSON.parse(raw) as Partial<AgentApiKeys>;
    return {
      gemini: typeof parsed.gemini === 'string' ? parsed.gemini.trim() : '',
      groq: typeof parsed.groq === 'string' ? parsed.groq.trim() : '',
      openrouter: typeof parsed.openrouter === 'string' ? parsed.openrouter.trim() : '',
      mistral: typeof parsed.mistral === 'string' ? parsed.mistral.trim() : '',
    };
  } catch {
    return { ...EMPTY_AGENT_KEYS };
  }
}

export function saveAgentApiKeys(keys: AgentApiKeys): void {
  try {
    const sanitized: AgentApiKeys = {
      gemini: keys.gemini.trim(),
      groq: keys.groq.trim(),
      openrouter: keys.openrouter.trim(),
      mistral: keys.mistral.trim(),
    };
    localStorage.setItem(AGENT_KEYS_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // ignore storage errors
  }
}

export function clearAgentApiKeys(): void {
  try {
    localStorage.removeItem(AGENT_KEYS_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export interface AgentChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  provider?: string;
  model?: string;
  attempts?: string[];
  isError?: boolean;
}

export interface AgentChatResult {
  reply: string;
  provider: AgentProviderId;
  model: string;
  attempts: string[];
}

const SYSTEM_PROMPT =
  'You are the autonomous upgrade advisor for AsfiTelecom (a bilingual EN/BN Vite + React + TypeScript + Tailwind v4 + PWA + Firebase mobile shop & servicing web app hosted on GitHub Pages in Siddhirganj, Narayanganj). Give concise, practical, mobile-first suggestions for UI/UX, SEO, accessibility, performance, or clean tasks the owner can queue for the daily GitHub Actions AI upgrade agent. Never ask for or output API keys or secrets.';

async function callGeminiBrowser(
  apiKey: string,
  model: string,
  messages: AgentChatMessage[],
  signal?: AbortSignal
): Promise<string> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent`;

  const contents = messages
    .filter((m) => !m.isError)
    .slice(-12)
    .map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));

  const resp = await fetch(endpoint, {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents,
      generationConfig: { temperature: 0.4, maxOutputTokens: 1024 },
    }),
  });

  if (resp.status === 429) {
    throw new Error(`Rate limit (429) on Gemini ${model}`);
  }
  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Gemini HTTP ${resp.status}: ${errText.slice(0, 140)}`);
  }

  const data = (await resp.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text =
    data.candidates?.[0]?.content?.parts
      ?.map((p) => p.text || '')
      .join('')
      .trim() || '';
  if (!text) throw new Error('Empty response from Gemini');
  return text;
}

async function callOpenAICompatBrowser(
  provider: AgentProviderMeta,
  apiKey: string,
  model: string,
  messages: AgentChatMessage[],
  signal?: AbortSignal
): Promise<string> {
  const baseUrl = provider.baseUrl || '';
  if (!baseUrl) throw new Error(`Missing baseUrl for ${provider.id}`);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
  };
  if (provider.id === 'openrouter') {
    headers['HTTP-Referer'] = window.location.origin;
    headers['X-Title'] = 'AsfiTelecom Agent Console';
  }

  const formattedMessages = [
    { role: 'system', content: SYSTEM_PROMPT },
    ...messages
      .filter((m) => !m.isError)
      .slice(-12)
      .map((m) => ({
        role: m.role,
        content: m.content,
      })),
  ];

  const resp = await fetch(`${baseUrl.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    signal,
    headers,
    body: JSON.stringify({
      model,
      temperature: 0.4,
      max_tokens: 1024,
      messages: formattedMessages,
    }),
  });

  if (resp.status === 429) {
    throw new Error(`Rate limit (429) on ${provider.shortLabel} ${model}`);
  }
  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`${provider.shortLabel} HTTP ${resp.status}: ${errText.slice(0, 140)}`);
  }

  const data = (await resp.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = data.choices?.[0]?.message?.content?.trim() || '';
  if (!text) throw new Error(`Empty response from ${provider.shortLabel}`);
  return text;
}

/**
 * Calls either a selected provider::model or cycles automatically through all
 * providers with keys saved in localStorage.
 */
export async function sendAgentChatWithFallback(params: {
  keys: AgentApiKeys;
  messages: AgentChatMessage[];
  selection: string; // 'auto' | `${providerId}::${model}`
  timeoutMs?: number;
}): Promise<AgentChatResult> {
  const { keys, messages, selection, timeoutMs = 40000 } = params;
  const attempts: string[] = [];

  const candidates: Array<{ provider: AgentProviderMeta; model: string }> = [];

  if (selection !== 'auto' && selection.includes('::')) {
    const [pid, model] = selection.split('::');
    const provider = AGENT_PROVIDERS.find((p) => p.id === pid);
    if (provider && model) {
      candidates.push({ provider, model });
    }
  } else {
    for (const provider of AGENT_PROVIDERS) {
      for (const model of provider.models) {
        candidates.push({ provider, model });
      }
    }
  }

  for (const { provider, model } of candidates) {
    const apiKey = keys[provider.id]?.trim();
    if (!apiKey) {
      attempts.push(`${provider.shortLabel}: no key`);
      continue;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);

    try {
      const reply =
        provider.id === 'gemini'
          ? await callGeminiBrowser(apiKey, model, messages, controller.signal)
          : await callOpenAICompatBrowser(provider, apiKey, model, messages, controller.signal);
      attempts.push(`${provider.shortLabel}/${model}: ok`);
      return { reply, provider: provider.id, model, attempts };
    } catch (err) {
      const reason =
        err instanceof DOMException && err.name === 'AbortError'
          ? 'timeout'
          : err instanceof Error
            ? err.message
            : String(err);
      attempts.push(`${provider.shortLabel}/${model}: failed (${reason.slice(0, 110)})`);
    } finally {
      window.clearTimeout(timer);
    }
  }

  throw new Error(
    attempts.length > 0
      ? `All selected providers failed. ${attempts.join(' · ')}`
      : 'No API keys configured yet. Open Settings → Keys to add a free Gemini, Groq, OpenRouter, or Mistral key.'
  );
}
