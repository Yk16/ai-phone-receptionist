import { env } from "../config/env.js";

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

let loading: Promise<void> | undefined;
let lastLoad = 0;

export async function warmOllama() {
  if (loading) return loading;
  if (Date.now() - lastLoad < 5 * 60_000) return;
  loading = fetch(`${env.ollamaBaseUrl}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: AbortSignal.timeout(30_000),
    body: JSON.stringify({ model: env.ollamaModel, messages: [], stream: false, keep_alive: "10m" }),
  }).then(async response => {
    await response.text();
    if (!response.ok) throw new Error("Ollama warm-up failed");
    lastLoad = Date.now();
  }).finally(() => { loading = undefined; });
  return loading;
}

export async function chatWithOllama(messages: ChatMessage[]): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 60_000);
  try {
    const res = await fetch(`${env.ollamaBaseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        model: env.ollamaModel,
        messages,
        stream: false,
        keep_alive: "10m",
        options: { temperature: 0.2, num_predict: 180 },
        // qwen3 models can emit "thinking"; disable for direct JSON replies.
        think: false,
      }),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`Ollama error ${res.status}: ${text.slice(0, 300)}`);
    }

    const data = (await res.json()) as {
      message?: { content?: string; thinking?: string };
      response?: string;
    };
    const content = (data.message?.content ?? data.response ?? "").trim();
    if (content) return content;
    // Fallback: some models may place text in thinking when misconfigured.
    const thinking = (data.message?.thinking ?? "").trim();
    if (thinking) return thinking;
    throw new Error("Ollama returned an empty response");
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error(`Ollama timed out after 60s (model=${env.ollamaModel}). Is Ollama running and is the model loaded?`);
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

export async function checkOllama(): Promise<{ ok: boolean; model: string; error?: string }> {
  try {
    const res = await fetch(`${env.ollamaBaseUrl}/api/tags`, { signal: AbortSignal.timeout(3000) });
    if (!res.ok) throw new Error(`status ${res.status}`);
    const data = (await res.json()) as { models?: Array<{ name?: string; model?: string }> };
    const models = data.models ?? [];
    const hasModel = models.some((m) => m.name === env.ollamaModel || m.model === env.ollamaModel || m.name?.startsWith(env.ollamaModel + ":") || m.model?.startsWith(env.ollamaModel + ":"));
    return { ok: hasModel, model: env.ollamaModel, ...(hasModel ? {} : { error: `Model ${env.ollamaModel} not pulled. Run: ollama pull ${env.ollamaModel}` }) };
  } catch (error) {
    return { ok: false, model: env.ollamaModel, error: error instanceof Error ? error.message : String(error) };
  }
}
