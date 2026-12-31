import type { IAuthenticateGeneric, Icon, ICredentialTestRequest, ICredentialType, INodeProperties } from 'n8n-workflow';

export class FsomeApi implements ICredentialType {
	name = 'fsomeApi';

	displayName = 'FSOME API';

	documentationUrl = 'https://fsome.com/api-docs';

	icon: Icon = { light: 'file:../icons/fsome.svg', dark: 'file:../icons/fsome.dark.svg' };

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			description: 'Make a key with the read scope at <a href="https://fsome.com/my-account#api-keys">My account, API keys</a>',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: { headers: { Authorization: '=Bearer {{$credentials.apiKey}}', 'X-FSOME-Client': 'n8n' } },
	};

	test: ICredentialTestRequest = {
		request: { baseURL: 'https://fsome.com', url: '/api/v2/usage' },
		rules: [
			{
				type: 'responseCode',
				properties: { value: 401, message: 'Your FSOME API key was refused. Copy it again from My account, API keys.' },
			},
		],
	};
}
