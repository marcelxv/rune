import type { LLMProvider } from "./types.js";

export class StubProvider implements LLMProvider {
  name = "stub";

  async generate(_prompt: string): Promise<string> {
    return [
      'version "0.1"',
      "",
      "input score: number",
      "",
      "initial review",
      "",
      "state review {",
      "  when score > 50 then approve",
      "  else reject",
      "}",
      "",
      "terminal approve",
      "terminal reject",
    ].join("\n");
  }
}

export interface DeepSeekProviderOptions {
  apiKey: string;
  model?: string;
  baseUrl?: string;
}

export class DeepSeekProvider implements LLMProvider {
  name = "deepseek";
  private apiKey: string;
  private model: string;
  private baseUrl: string;

  constructor(options: DeepSeekProviderOptions) {
    this.apiKey = options.apiKey;
    this.model = options.model ?? "deepseek-chat";
    this.baseUrl = options.baseUrl ?? "https://api.deepseek.com/v1";
  }

  async generate(prompt: string): Promise<string> {
    const response = await fetch(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        messages: [{ role: "user", content: prompt }],
        temperature: 0,
      }),
    });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(`DeepSeek API error ${response.status}: ${body}`);
    }

    const data = (await response.json()) as {
      choices: Array<{ message: { content: string } }>;
    };

    const content = data.choices[0]?.message?.content;
    if (!content) {
      throw new Error("DeepSeek returned an empty response");
    }

    return content;
  }
}

export function createProvider(name: string, options?: DeepSeekProviderOptions): LLMProvider {
  switch (name) {
    case "stub":
      return new StubProvider();
    case "deepseek": {
      if (!options?.apiKey) {
        throw new Error("DeepSeek provider requires an apiKey");
      }
      return new DeepSeekProvider(options as DeepSeekProviderOptions);
    }
    default:
      throw new Error(
        `Unknown LLM provider: '${name}'. Available: stub, deepseek`
      );
  }
}
