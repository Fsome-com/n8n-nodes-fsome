import type { IDataObject, INodeExecutionData, INodeType, INodeTypeDescription, IPollFunctions } from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import { buildFilters, fsomeList, getSavedSearches } from '../shared/api';
import { FILTERS } from '../shared/fields';

const TABLES: Record<string, string> = {
	acquisition: 'acquisitions',
	fundingRound: 'funding_rounds',
	leadershipChange: 'leadership_changes',
};
const MAX_PER_POLL = 1000;
const REMEMBER = 2000;
const TEST_RECORDS = 3;

export class FsomeTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'FSOME Trigger',
		name: 'fsomeTrigger',
		icon: { light: 'file:../../icons/fsome.svg', dark: 'file:../../icons/fsome.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["event"]}}',
		description: 'Starts the workflow when FSOME has a new funding round, acquisition, leadership change or contact',
		defaults: { name: 'FSOME Trigger' },
		polling: true,
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'fsomeApi', required: true }],
		properties: [
			{
				displayName: 'Event',
				name: 'event',
				type: 'options',
				options: [
					{ name: 'New Acquisition', value: 'acquisition' },
					{ name: 'New Contact in Saved Search', value: 'savedSearch' },
					{ name: 'New Funding Round', value: 'fundingRound' },
					{ name: 'New Leadership Change', value: 'leadershipChange' },
				],
				default: 'fundingRound',
			},
			{
				displayName: 'The trigger starts with records that FSOME adds after you turn the workflow on. Every new record uses a credit.',
				name: 'notice',
				type: 'notice',
				default: '',
			},
			{
				displayName: 'Saved Search Name or ID',
				name: 'savedSearch',
				type: 'options',
				typeOptions: { loadOptionsMethod: 'getSavedSearches' },
				required: true,
				default: '',
				description: 'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
				displayOptions: { show: { event: ['savedSearch'] } },
			},
			...Object.keys(TABLES).map((event) => ({
				displayName: 'Filters',
				name: 'filters',
				type: 'collection' as const,
				placeholder: 'Add Filter',
				default: {},
				displayOptions: { show: { event: [event] } },
				options: FILTERS[event].filter((f) => !f.name.endsWith('_within')),
			})),
			{
				displayName: 'Filters (JSON)',
				name: 'filtersJson',
				type: 'json',
				default: '',
				placeholder: '{"amount_usd": {"min": 1000000}}',
				description: 'Any other filter of the <a href="https://fsome.com/api-docs">FSOME API</a>',
				displayOptions: { show: { event: Object.keys(TABLES) } },
			},
		],
	};

	methods = { loadOptions: { getSavedSearches } };

	async poll(this: IPollFunctions): Promise<INodeExecutionData[][] | null> {
		const event = this.getNodeParameter('event') as string;
		let path: string;
		let body: IDataObject = {};
		if (event === 'savedSearch') {
			const id = String(this.getNodeParameter('savedSearch', ''));
			if (!/^\d+$/.test(id)) throw new NodeOperationError(this.getNode(), 'Choose a saved search');
			path = `/api/v2/saved_searches/${id}/contacts`;
		} else {
			path = `/api/v2/${TABLES[event]}/search`;
			body = {
				filters: buildFilters(this.getNode(), this.getNodeParameter('filters', {}) as IDataObject, this.getNodeParameter('filtersJson', '')),
			};
		}

		if (this.getMode() === 'manual') {
			// "Fetch Test Event": the latest records, without a feed, so the state of the live workflow does not move
			const latest = await fsomeList.call(this, path, { ...body, sort: 'added' }, TEST_RECORDS);
			return latest.length ? [this.helpers.returnJsonArray(latest)] : null;
		}

		const state = this.getWorkflowStaticData('node');
		const watching = JSON.stringify([path, body]);
		const feed = `n8n-${this.getWorkflow().id}-${this.getNode().id}`.slice(0, 80);
		const records = await fsomeList.call(this, path, { ...body, feed }, MAX_PER_POLL);

		// A feed repeats its last batch until there is a newer one, so ids that were handled are remembered.
		// The first answer, also after a change of the event or its filters, holds older records: it is the starting point.
		const starting = state.watching !== watching;
		const seen = new Set(starting ? [] : ((state.seen as number[] | undefined) ?? []));
		const fresh = records.filter((r) => !seen.has(r.id as number));
		for (const r of records) {
			seen.delete(r.id as number);
			seen.add(r.id as number);
		}
		state.watching = watching;
		state.seen = [...seen].slice(-REMEMBER);
		return !starting && fresh.length ? [this.helpers.returnJsonArray(fresh)] : null;
	}
}
