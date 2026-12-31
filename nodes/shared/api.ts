import type {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestMethods,
	ILoadOptionsFunctions,
	INode,
	INodePropertyOptions,
	IPollFunctions,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeOperationError } from 'n8n-workflow';

type Context = IExecuteFunctions | ILoadOptionsFunctions | IPollFunctions;
export interface FsomePage extends IDataObject {
	data: IDataObject[];
	has_more: boolean;
	next_cursor: string | null;
}

const BASE_URL = 'https://fsome.com';
const PAGE_SIZE = 100;

export async function fsomeRequest(
	this: Context,
	method: IHttpRequestMethods,
	path: string,
	body?: IDataObject,
	itemIndex?: number,
): Promise<IDataObject> {
	const response = (await this.helpers.httpRequestWithAuthentication.call(this, 'fsomeApi', {
		method,
		url: BASE_URL + path,
		body,
		json: true,
		returnFullResponse: true,
		ignoreHttpStatusErrors: true,
	})) as { statusCode: number; headers: IDataObject; body: unknown };
	const answer = (
		typeof response.body === 'string' ? parseJson(response.body) : (response.body ?? {})
	) as IDataObject;
	if (response.statusCode >= 200 && response.statusCode < 300) return answer;
	throw toError(this.getNode(), response.statusCode, response.headers ?? {}, answer, itemIndex);
}

function parseJson(text: string): IDataObject {
	try {
		return JSON.parse(text) as IDataObject;
	} catch {
		return {};
	}
}

export function toError(node: INode, status: number, headers: IDataObject, problem: IDataObject, itemIndex?: number) {
	const code = problem.error ? String(problem.error) : '';
	let message = String(problem.detail || problem.title || `FSOME answered with status ${status}`);
	if (status === 401) message = 'Your FSOME API key was refused. Copy it again from My account, API keys.';
	if (status === 429 && headers['retry-after']) message = `${message} Try again in ${headers['retry-after']} seconds.`;
	return new NodeApiError(node, { ...problem, message } as JsonObject, {
		message,
		description: code ? `FSOME error code: ${code}` : undefined,
		httpCode: String(status),
		itemIndex,
	});
}

/** Reads pages until `max` records or the end. */
export async function fsomeList(
	this: Context,
	path: string,
	body: IDataObject,
	max: number,
	itemIndex?: number,
): Promise<IDataObject[]> {
	const records: IDataObject[] = [];
	let cursor: string | null = null;
	while (records.length < max) {
		const page = (await fsomeRequest.call(
			this,
			'POST',
			path,
			{ ...body, limit: Math.min(PAGE_SIZE, max - records.length), ...(cursor ? { cursor } : {}) },
			itemIndex,
		)) as FsomePage;
		records.push(...page.data);
		if (!page.has_more || !page.next_cursor || page.data.length === 0) break;
		cursor = page.next_cursor;
	}
	return records;
}

export async function getSavedSearches(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
	const answer = await fsomeRequest.call(this, 'GET', '/api/v2/saved_searches');
	return (answer.data as IDataObject[])
		.filter((s) => s.contacts_available !== false)
		.map((s) => ({ name: String(s.name), value: s.id as number }));
}

const LISTS = [
	'job_titles', 'person_countries', 'company_countries', 'company_domains', 'industries', 'keywords', 'countries',
	'investment_types', 'acquirer_countries', 'departments',
];

/** The simple fields and "Filters (JSON)" as one filter object; the JSON wins when both name the same filter. */
export function buildFilters(node: INode, simple: IDataObject, json: unknown, itemIndex?: number): IDataObject {
	const filters: IDataObject = {};
	for (const [name, value] of Object.entries(simple)) {
		if (value === '' || value === null || value === undefined) continue;
		if (LISTS.includes(name)) {
			const list = (Array.isArray(value) ? value : String(value).split(',')).map((v) => String(v).trim()).filter(Boolean);
			if (list.length) filters[name] = list;
		} else if (name === 'employees') {
			const range = ((value as IDataObject).range ?? {}) as IDataObject;
			const min = Number(range.min) || 0;
			const max = Number(range.max) || 0;
			if (min || max) filters.employees = { ...(min ? { min } : {}), ...(max ? { max } : {}) };
		} else if (Array.isArray(value)) {
			if (value.length) filters[name] = value;
		} else if (value !== false) {
			filters[name] = value;
		}
	}
	let extra: unknown = json;
	if (typeof json === 'string') {
		if (!json.trim()) return filters;
		try {
			extra = JSON.parse(json);
		} catch {
			throw new NodeOperationError(node, 'Filters (JSON) is not valid JSON', { itemIndex });
		}
	}
	if (extra === undefined || extra === null) return filters;
	if (typeof extra !== 'object' || Array.isArray(extra)) {
		throw new NodeOperationError(node, 'Filters (JSON) must be an object, such as {"levels": ["vp"]}', { itemIndex });
	}
	return { ...filters, ...(extra as IDataObject) };
}
