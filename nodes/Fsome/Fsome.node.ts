import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeProperties,
	INodeType,
	INodeTypeDescription,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import { buildFilters, fsomeList, fsomeRequest, getSavedSearches } from '../shared/api';
import { FILTERS } from '../shared/fields';

const TABLES: Record<string, { table: string; one: string; many: string }> = {
	acquisition: { table: 'acquisitions', one: 'an acquisition', many: 'acquisitions' },
	company: { table: 'companies', one: 'a company', many: 'companies' },
	contact: { table: 'contacts', one: 'a contact', many: 'contacts' },
	fundingRound: { table: 'funding_rounds', one: 'a funding round', many: 'funding rounds' },
	investment: { table: 'investments', one: 'an investment', many: 'investments' },
	leadershipChange: { table: 'leadership_changes', one: 'a leadership change', many: 'leadership changes' },
	news: { table: 'news', one: 'a news article', many: 'news articles' },
	person: { table: 'people', one: 'a person', many: 'people' },
};

function operations(resource: string): INodeProperties {
	const { one, many } = TABLES[resource];
	const options = [
		{ name: 'Count', value: 'count', action: `Count ${many}`, description: 'Count the matches. This is free.' },
		...(resource === 'contact' || resource === 'company'
			? [{ name: 'Enrich', value: 'enrich', action: `Enrich ${one}`, description: 'Fill in what is missing about a record you already have' }]
			: []),
		{ name: 'Get', value: 'get', action: `Get ${one}`, description: 'Get one record by its FSOME ID' },
		...(resource === 'contact'
			? [{ name: 'Get Many at Company', value: 'getAtCompany', action: 'Get contacts at a company', description: 'Get the contacts of one company' }]
			: []),
		{ name: 'Search', value: 'search', action: `Search ${many}`, description: 'Find records with filters' },
	];
	return {
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: [resource] } },
		options,
		default: 'search',
	};
}

function filterFields(resource: string): INodeProperties[] {
	const operation = resource === 'contact' ? ['search', 'count', 'getAtCompany'] : ['search', 'count'];
	return [
		{
			displayName: 'Filters',
			name: 'filters',
			type: 'collection',
			placeholder: 'Add Filter',
			default: {},
			displayOptions: { show: { resource: [resource], operation } },
			options: FILTERS[resource],
		},
	];
}

const LIST_OPERATIONS = ['search', 'getAtCompany', 'getNewContacts'];

export class Fsome implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'FSOME',
		name: 'fsome',
		icon: { light: 'file:../../icons/fsome.svg', dark: 'file:../../icons/fsome.dark.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Find and enrich B2B contacts and companies, and read funding, acquisition and leadership signals',
		defaults: { name: 'FSOME' },
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'fsomeApi', required: true }],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Account', value: 'account' },
					{ name: 'Acquisition', value: 'acquisition' },
					{ name: 'Company', value: 'company' },
					{ name: 'Contact', value: 'contact' },
					{ name: 'Funding Round', value: 'fundingRound' },
					{ name: 'Investment', value: 'investment' },
					{ name: 'Leadership Change', value: 'leadershipChange' },
					{ name: 'News', value: 'news' },
					{ name: 'Person', value: 'person', description: 'Founders, executives and investors' },
					{ name: 'Saved Search', value: 'savedSearch' },
				],
				default: 'contact',
			},
			...Object.keys(TABLES).map(operations),
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['account'] } },
				options: [
					{ name: 'Get Filter Catalog', value: 'getFilters', action: 'Get the filter catalog', description: 'List every filter of every table' },
					{ name: 'Get Usage', value: 'getUsage', action: 'Get usage', description: 'See your limits and the credits that are left' },
				],
				default: 'getUsage',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['savedSearch'] } },
				options: [
					{ name: 'Get New Contacts', value: 'getNewContacts', action: 'Get new contacts of a saved search', description: 'Get the contacts of a saved search, the newest first' },
					{ name: 'List', value: 'list', action: 'List saved searches' },
				],
				default: 'list',
			},
			{
				displayName: 'ID',
				name: 'id',
				type: 'string',
				required: true,
				default: '',
				description: 'The FSOME ID of the record, a number',
				displayOptions: { show: { resource: Object.keys(TABLES), operation: ['get'] } },
			},
			{
				displayName: 'Company ID',
				name: 'companyId',
				type: 'string',
				required: true,
				default: '',
				description: 'The FSOME ID of the company, a number. Company: Enrich returns it.',
				displayOptions: { show: { resource: ['contact'], operation: ['getAtCompany'] } },
			},
			{
				displayName: 'Look Up By',
				name: 'lookupBy',
				type: 'options',
				required: true,
				options: [
					{ name: 'LinkedIn URL', value: 'linkedin' },
					{ name: 'Name and Company Domain', value: 'name' },
					{ name: 'Work Email', value: 'email' },
				],
				default: 'email',
				displayOptions: { show: { resource: ['contact'], operation: ['enrich'] } },
			},
			{
				displayName: 'Look Up By',
				name: 'companyLookupBy',
				type: 'options',
				required: true,
				options: [
					{ name: 'LinkedIn URL', value: 'linkedin' },
					{ name: 'Website Domain', value: 'domain' },
				],
				default: 'domain',
				displayOptions: { show: { resource: ['company'], operation: ['enrich'] } },
			},
			{
				displayName: 'Work Email',
				name: 'email',
				type: 'string',
				placeholder: 'jane@example.com',
				required: true,
				default: '',
				displayOptions: { show: { resource: ['contact'], operation: ['enrich'], lookupBy: ['email'] } },
			},
			{
				displayName: 'LinkedIn URL',
				name: 'linkedinUrl',
				type: 'string',
				placeholder: 'https://www.linkedin.com/in/jane-doe-example',
				required: true,
				default: '',
				displayOptions: { show: { resource: ['contact'], operation: ['enrich'], lookupBy: ['linkedin'] } },
			},
			{
				displayName: 'LinkedIn URL',
				name: 'linkedinUrl',
				type: 'string',
				placeholder: 'https://www.linkedin.com/company/example-robotics',
				required: true,
				default: '',
				displayOptions: { show: { resource: ['company'], operation: ['enrich'], companyLookupBy: ['linkedin'] } },
			},
			{
				displayName: 'Full Name',
				name: 'fullName',
				type: 'string',
				placeholder: 'Jane Doe',
				required: true,
				default: '',
				displayOptions: { show: { resource: ['contact'], operation: ['enrich'], lookupBy: ['name'] } },
			},
			{
				displayName: 'Company Domain',
				name: 'domain',
				type: 'string',
				placeholder: 'example.com',
				required: true,
				default: '',
				displayOptions: { show: { resource: ['contact'], operation: ['enrich'], lookupBy: ['name'] } },
			},
			{
				displayName: 'Website Domain',
				name: 'domain',
				type: 'string',
				placeholder: 'example.com',
				required: true,
				default: '',
				displayOptions: { show: { resource: ['company'], operation: ['enrich'], companyLookupBy: ['domain'] } },
			},
			{
				displayName: 'Saved Search Name or ID',
				name: 'savedSearch',
				type: 'options',
				typeOptions: { loadOptionsMethod: 'getSavedSearches' },
				required: true,
				default: '',
				description: 'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
				displayOptions: { show: { resource: ['savedSearch'], operation: ['getNewContacts'] } },
			},
			{
				displayName: 'Return All',
				name: 'returnAll',
				type: 'boolean',
				default: false,
				description: 'Whether to return all results or only up to a given limit',
				displayOptions: { show: { operation: LIST_OPERATIONS } },
			},
			{
				displayName: 'Limit',
				name: 'limit',
				type: 'number',
				typeOptions: { minValue: 1 },
				default: 50,
				description: 'Max number of results to return',
				displayOptions: { show: { operation: LIST_OPERATIONS, returnAll: [false] } },
			},
			...Object.keys(TABLES).flatMap(filterFields),
			{
				displayName: 'Filters (JSON)',
				name: 'filtersJson',
				type: 'json',
				default: '',
				placeholder: '{"revenue_usd": {"min": 1000000}}',
				description: 'Any other filter of the <a href="https://fsome.com/api-docs">FSOME API</a>. Account: Get Filter Catalog lists them.',
				displayOptions: { show: { resource: Object.keys(TABLES), operation: ['search', 'count', 'getAtCompany'] } },
			},
		],
	};

	methods = { loadOptions: { getSavedSearches } };

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const input = this.getInputData();
		const output: INodeExecutionData[] = [];
		for (let i = 0; i < input.length; i++) {
			try {
				const records = await runItem.call(this, i);
				output.push(...records.map((json) => ({ json, pairedItem: { item: i } })));
			} catch (error) {
				if (!this.continueOnFail()) {
					if (error instanceof NodeApiError) throw new NodeApiError(this.getNode(), error as unknown as JsonObject);
					throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
				}
				output.push({ json: { error: (error as Error).message }, pairedItem: { item: i } });
			}
		}
		return [output];
	}
}

async function runItem(this: IExecuteFunctions, i: number): Promise<IDataObject[]> {
	const resource = this.getNodeParameter('resource', i) as string;
	const operation = this.getNodeParameter('operation', i) as string;
	const text = (name: string) => String(this.getNodeParameter(name, i, '') ?? '').trim();
	const recordId = (name: string) => {
		const id = text(name);
		if (!/^\d+$/.test(id)) throw new NodeOperationError(this.getNode(), 'The ID must be a number', { itemIndex: i });
		return id;
	};
	const max = () => ((this.getNodeParameter('returnAll', i, false) as boolean) ? Infinity : (this.getNodeParameter('limit', i, 50) as number));
	const filters = () => buildFilters(this.getNode(), this.getNodeParameter('filters', i, {}) as IDataObject, this.getNodeParameter('filtersJson', i, ''), i);

	if (resource === 'account') {
		if (operation === 'getUsage') return [await fsomeRequest.call(this, 'GET', '/api/v2/usage', undefined, i)];
		return (await fsomeRequest.call(this, 'GET', '/api/v2/meta/filters', undefined, i)).tables as IDataObject[];
	}
	if (resource === 'savedSearch') {
		if (operation === 'list') return (await fsomeRequest.call(this, 'GET', '/api/v2/saved_searches', undefined, i)).data as IDataObject[];
		return await fsomeList.call(this, `/api/v2/saved_searches/${recordId('savedSearch')}/contacts`, { sort: 'added' }, max(), i);
	}
	const path = `/api/v2/${TABLES[resource].table}`;
	switch (operation) {
		case 'search':
			return await fsomeList.call(this, `${path}/search`, { filters: filters() }, max(), i);
		case 'count':
			return [await fsomeRequest.call(this, 'POST', `${path}/count`, { filters: filters() }, i)];
		case 'get':
			return [await fsomeRequest.call(this, 'GET', `${path}/${recordId('id')}`, undefined, i)];
		case 'getAtCompany':
			return await fsomeList.call(this, `/api/v2/companies/${recordId('companyId')}/contacts`, { filters: filters() }, max(), i);
		case 'enrich': {
			const by = text(resource === 'contact' ? 'lookupBy' : 'companyLookupBy');
			const body: IDataObject = { allow_empty: true };
			if (by === 'email') body.email = text('email');
			if (by === 'linkedin') body.linkedin_url = text('linkedinUrl');
			if (by === 'name') body.name = text('fullName');
			if (by === 'name' || by === 'domain') body.domain = text('domain');
			if (Object.values(body).includes('')) {
				throw new NodeOperationError(this.getNode(), 'The value to look up is empty', { itemIndex: i });
			}
			return [await fsomeRequest.call(this, 'POST', `${path}/enrich`, body, i)];
		}
		default:
			throw new NodeOperationError(this.getNode(), `The operation "${operation}" is not known`, { itemIndex: i });
	}
}
