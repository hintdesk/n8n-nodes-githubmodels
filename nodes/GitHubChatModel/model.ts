import {
	BaseChatModel,
	type ChatModelConfig,
	type FinishReason,
	type GenerateResult,
	type Message,
	type MessageContent,
	type StreamChunk,
} from '@n8n/ai-node-sdk';

export interface GitHubModelsConfig extends ChatModelConfig {
	url: string;
	apiKey: string;
}

interface OpenAITextContent {
	type: 'text';
	text: string;
}

interface OpenAIImageContent {
	type: 'image_url';
	image_url: { url: string; detail?: string };
}

type OpenAIContentPart = OpenAITextContent | OpenAIImageContent;

interface OpenAIMessage {
	role: string;
	content: string | OpenAIContentPart[];
}

interface OpenAIChatResponse {
	id?: string;
	choices: Array<{
		message: { role: string; content: string };
		finish_reason: string;
	}>;
	usage?: {
		prompt_tokens: number;
		completion_tokens: number;
		total_tokens: number;
	};
}

interface OpenAIChatStreamChunk {
	id?: string;
	choices: Array<{
		delta: { role?: string; content?: string };
		finish_reason: string | null;
	}>;
}

interface RequestConfig {
	httpRequest: (
		method: 'POST',
		url: string,
		body: object,
		headers: Record<string, string>,
	) => Promise<{ body: unknown }>;
}

function contentToOpenAI(content: MessageContent): OpenAIContentPart | null {
	if (content.type === 'text') {
		return { type: 'text', text: content.text };
	}
	if (content.type === 'file') {
		// Treat base64 data as an image for vision models
		const data = content.data;
		if (typeof data === 'string') {
			const mimeType = content.mediaType ?? 'image/jpeg';
			return {
				type: 'image_url',
				image_url: { url: `data:${mimeType};base64,${data}` },
			};
		}
	}
	// Skip tool-call, tool-result, reasoning, etc.
	return null;
}

function messagesToOpenAI(messages: Message[]): OpenAIMessage[] {
	return messages.map((m) => {
		const parts = m.content
			.map((c) => contentToOpenAI(c))
			.filter((p): p is OpenAIContentPart => p !== null);

		// If all parts are plain text, use a single string for simplicity
		const hasNonText = parts.some((p) => p.type !== 'text');
		const content: string | OpenAIContentPart[] = hasNonText
			? parts
			: parts.map((p) => (p as OpenAITextContent).text).join('\n');

		return { role: m.role, content };
	});
}

export class GitHubChatModel extends BaseChatModel<GitHubModelsConfig> {
	private baseURL: string;
	private apiKey: string;

	constructor(
		modelId: string,
		private requests: RequestConfig,
		config: GitHubModelsConfig,
	) {
		super('github-models', modelId, config);
		this.baseURL = config.url.replace(/\/$/, '');
		this.apiKey = config.apiKey;
	}

	async generate(messages: Message[], config?: GitHubModelsConfig): Promise<GenerateResult> {
		const merged = this.mergeConfig(config);
		const requestBody: Record<string, unknown> = {
			model: this.modelId,
			messages: messagesToOpenAI(messages),
			stream: false,
		};

		if (merged.temperature !== undefined) requestBody.temperature = merged.temperature;
		if (merged.maxTokens !== undefined) requestBody.max_tokens = merged.maxTokens;

		const response = await this.requests.httpRequest(
			'POST',
			`${this.baseURL}/chat/completions`,
			requestBody,
			{ Authorization: `Bearer ${this.apiKey}` },
		);

		const body = response.body as OpenAIChatResponse;
		const choice = body.choices[0];

		const message: Message = {
			role: 'assistant',
			content: [{ type: 'text', text: choice.message.content ?? '' }],
		};

		return {
			id: body.id,
			finishReason: (choice.finish_reason as FinishReason) ?? 'stop',
			usage: {
				promptTokens: body.usage?.prompt_tokens ?? 0,
				completionTokens: body.usage?.completion_tokens ?? 0,
				totalTokens: body.usage?.total_tokens ?? 0,
			},
			message,
		};
	}

	async *stream(messages: Message[], config?: GitHubModelsConfig): AsyncIterable<StreamChunk> {
		const merged = this.mergeConfig(config);
		const requestBody: Record<string, unknown> = {
			model: this.modelId,
			messages: messagesToOpenAI(messages),
			stream: true,
		};

		if (merged.temperature !== undefined) requestBody.temperature = merged.temperature;
		if (merged.maxTokens !== undefined) requestBody.max_tokens = merged.maxTokens;

		const url = `${this.baseURL}/chat/completions`;
		const reqHeaders: Record<string, string> = {
			Authorization: `Bearer ${this.apiKey}`,
			'Content-Type': 'application/json',
			Accept: 'text/event-stream',
		};

		// Use native fetch for SSE streaming (Node.js 18+)
		const response = await fetch(url, {
			method: 'POST',
			headers: reqHeaders,
			body: JSON.stringify(requestBody),
		});

		if (!response.ok) {
			const errorText = await response.text();
			throw new Error(`GitHub Models API error ${response.status}: ${errorText}`);
		}

		if (!response.body) {
			throw new Error('No response body for streaming request');
		}

		const reader = (response.body as ReadableStream<Uint8Array>).getReader();
		const decoder = new TextDecoder();
		let buffer = '';
		let finishReason: FinishReason = 'stop';

		try {
			while (true) {
				const { done, value } = await reader.read();
				if (done) break;

				buffer += decoder.decode(value, { stream: true });
				const lines = buffer.split('\n');
				buffer = lines.pop() ?? '';

				for (const line of lines) {
					const trimmed = line.trim();
					if (!trimmed || trimmed.startsWith(':')) continue;

					if (trimmed.startsWith('data:')) {
						const data = trimmed.slice(5).trim();
						if (data === '[DONE]') break;

						try {
							const parsed = JSON.parse(data) as OpenAIChatStreamChunk;
							const streamChoice = parsed.choices?.[0];
							if (!streamChoice) continue;

							if (streamChoice.finish_reason) {
								finishReason = streamChoice.finish_reason as FinishReason;
							}

							const content = streamChoice.delta?.content;
							if (content) {
								yield { type: 'text-delta', delta: content };
							}
						} catch {
							// Skip unparseable lines
						}
					}
				}
			}
		} finally {
			reader.releaseLock();
		}

		yield { type: 'finish', finishReason };
	}
}
