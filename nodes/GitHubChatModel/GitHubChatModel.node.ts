import type { INodeType, INodeTypeDescription, ISupplyDataFunctions } from 'n8n-workflow';
import { NodeConnectionTypes } from 'n8n-workflow';
import { supplyModel } from '@n8n/ai-node-sdk';
import { GitHubChatModel } from './model';

type ModelOptions = {
	temperature?: number;
	maxTokens?: number;
};

export class GitHubChatModelNode implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'GitHub Models Chat Model',
		name: 'gitHubChatModel',
		icon: {
			light: 'file:../../icons/githubmodels.svg',
			dark: 'file:../../icons/githubmodels.dark.svg',
		},
		group: ['transform'],
		version: [1],
		description: 'Use GitHub Models as an LLM provider for AI chains and agents',
		defaults: {
			name: 'GitHub Models Chat Model',
		},
		codex: {
			categories: ['AI'],
			subcategories: {
				AI: ['Language Models', 'Root Nodes'],
				'Language Models': ['Chat Models (Recommended)'],
			},
			resources: {
				primaryDocumentation: [
					{
						url: 'https://docs.github.com/en/github-models',
					},
				],
			},
		},
		inputs: [],
		outputs: [NodeConnectionTypes.AiLanguageModel],
		outputNames: ['Model'],
		credentials: [
			{
				name: 'gitHubModelsApi',
				required: true,
			},
		],
		properties: [
			{
				displayName: 'Model',
				name: 'model',
				type: 'string',
				default: 'openai/gpt-4.1-mini',
				description:
					'The model to use for generating completions. See the <a href="https://github.com/marketplace/models" target="_blank">GitHub Models Marketplace</a> for available models.',
				placeholder: 'e.g. openai/gpt-4.1, meta/Llama-3.3-70B-Instruct',
			},
			{
				displayName: 'Options',
				name: 'options',
				placeholder: 'Add Option',
				description: 'Additional options to configure the model behaviour',
				type: 'collection',
				default: {},
				options: [
					{
						displayName: 'Sampling Temperature',
						name: 'temperature',
						type: 'number',
						default: 0.7,
						typeOptions: { maxValue: 2, minValue: 0, numberPrecision: 2 },
						description:
							'Controls randomness: lower values produce more focused and deterministic outputs, higher values produce more random outputs. Range: 0–2.',
					},
					{
						displayName: 'Max Tokens',
						name: 'maxTokens',
						type: 'number',
						default: -1,
						typeOptions: { minValue: -1 },
						description:
							'Maximum number of tokens to generate in the response. Set to -1 to use the model default.',
					},
				],
			},
		],
	};

	async supplyData(this: ISupplyDataFunctions, itemIndex: number) {
		const credentials = await this.getCredentials('gitHubModelsApi');
		const modelName = this.getNodeParameter('model', itemIndex) as string;
		const options = this.getNodeParameter('options', itemIndex, {}) as ModelOptions;

		const apiKey = credentials.apiKey as string;
		const url = (credentials.url as string) || 'https://models.github.ai/inference';

		const model = new GitHubChatModel(
			modelName,
			{
				httpRequest: async (method, reqUrl, body, headers) => {
					const response = await this.helpers.httpRequest({
						method,
						url: reqUrl,
						body,
						headers: {
							'Content-Type': 'application/json',
							...headers,
						},
						json: true,
					});
					return { body: response };
				},
			},
			{
				url,
				apiKey,
				temperature: options.temperature,
				maxTokens: options.maxTokens !== undefined && options.maxTokens >= 0
					? options.maxTokens
					: undefined,
			},
		);

		return supplyModel(this, model);
	}
}
