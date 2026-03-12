import type {
	ICredentialDataDecryptedObject,
	ICredentialTestRequest,
	ICredentialType,
	IHttpRequestOptions,
	INodeProperties,
	Icon,
} from 'n8n-workflow';

export class GitHubModelsApi implements ICredentialType {
	name = 'gitHubModelsApi';

	displayName = 'GitHub Models API';

	documentationUrl = 'https://docs.github.com/en/github-models';

	icon: Icon = {
		light: 'file:../icons/githubmodels.svg',
		dark: 'file:../icons/githubmodels.dark.svg',
	};

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			description:
				'Your GitHub personal access token. Generate one at https://github.com/settings/tokens',
		},
		{
			displayName: 'Base URL',
			name: 'url',
			type: 'string',
			default: 'https://models.github.ai/inference',
			description: 'Base URL for the GitHub Models inference API',
		},
	];

	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{$credentials?.url}}',
			url: '/chat/completions',
			method: 'POST',
			body: {
				model: 'openai/gpt-4.1-mini',
				messages: [{ role: 'user', content: 'Hi' }],
				max_tokens: 1,
			},
			json: true,
		},
	};

	async authenticate(
		credentials: ICredentialDataDecryptedObject,
		requestOptions: IHttpRequestOptions,
	): Promise<IHttpRequestOptions> {
		requestOptions.headers ??= {};
		requestOptions.headers['Authorization'] = `Bearer ${credentials.apiKey}`;
		return requestOptions;
	}
}
