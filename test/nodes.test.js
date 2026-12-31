// Runs the built nodes against a strict local stand-in for the FSOME API (test/mock).
const test = require('node:test');
const assert = require('node:assert/strict');
const { Fsome } = require('../dist/nodes/Fsome/Fsome.node.js');
const { FsomeTrigger } = require('../dist/nodes/FsomeTrigger/FsomeTrigger.node.js');

let api;
test.before(async () => {
	const { start } = await import('./mock/mock.mjs');
	api = await start(0);
});
test.after(() => api.close());

const log = async () => (await fetch(`${api.url}/__log`)).json();
const reset = () => fetch(`${api.url}/__reset`);

function context(params, { key = 'test-key', items = [{ json: {} }], mode = 'trigger', state = {}, keepGoing = false } = {}) {
	const node = { id: 'node-1', name: 'FSOME', type: 'fsome', typeVersion: 1, position: [0, 0], parameters: {} };
	const value = (name, fallback) => (name in params ? params[name] : fallback);
	return {
		getNode: () => node,
		getInputData: () => items,
		getMode: () => mode,
		getWorkflow: () => ({ id: 'wf-1' }),
		getWorkflowStaticData: () => state,
		continueOnFail: () => keepGoing,
		// the action node passes (name, item, fallback), the trigger (name, fallback)
		getNodeParameter: (name, a, b) => value(name, typeof a === 'number' ? b : a),
		helpers: {
			returnJsonArray: (rows) => [rows].flat().map((json) => ({ json })),
			constructExecutionMetaData: (rows, { itemData }) => rows.map((r) => ({ ...r, pairedItem: itemData })),
			httpRequestWithAuthentication: async (_name, o) => {
				const res = await fetch(o.url.replace('https://fsome.com', api.url), {
					method: o.method,
					headers: { authorization: `Bearer ${key}`, 'x-fsome-client': 'n8n', 'content-type': 'application/json' },
					body: o.body ? JSON.stringify(o.body) : undefined,
				});
				return { statusCode: res.status, headers: Object.fromEntries(res.headers), body: await res.json() };
			},
		},
	};
}
const run = async (params, options) => (await new Fsome().execute.call(context(params, options)))[0];
const poll = async (params, options) => (await new FsomeTrigger().poll.call(context(params, options)))?.[0] ?? null;

for (const resource of ['acquisition', 'company', 'contact', 'fundingRound', 'investment', 'leadershipChange', 'news', 'person']) {
	test(`${resource}: search, count and get`, async () => {
		const rows = await run({ resource, operation: 'search', returnAll: false, limit: 2 });
		assert.equal(rows.length, 2);
		assert.equal(typeof (await run({ resource, operation: 'count' }))[0].json.total, 'number');
		assert.ok((await run({ resource, operation: 'get', id: String(rows[0].json.id) }))[0].json.id);
	});
}

test('contact: every simple filter reaches the API in its right form', async () => {
	await reset();
	await run({
		resource: 'contact', operation: 'search', returnAll: false, limit: 1,
		filters: { job_titles: 'VP of Sales, CRO', levels: ['vp'], employees: { range: { min: 51, max: 200 } }, has_email: true, has_mobile: false },
		filtersJson: '{"industries": ["Robotics"]}',
	});
	assert.deepEqual((await log()).at(-1).body.filters, {
		job_titles: ['VP of Sales', 'CRO'], levels: ['vp'], employees: { min: 51, max: 200 }, has_email: true, industries: ['Robotics'],
	});
});

test('Return All reads every page', async () => {
	const rows = await run({ resource: 'company', operation: 'search', returnAll: true });
	assert.equal(rows.length, 230);
	assert.equal(new Set(rows.map((r) => r.json.id)).size, 230);
});

test('enrich, contacts at a company and saved searches', async () => {
	assert.equal((await run({ resource: 'contact', operation: 'enrich', lookupBy: 'email', email: 'jane@example.com' }))[0].json.found, true);
	assert.equal((await run({ resource: 'contact', operation: 'enrich', lookupBy: 'name', fullName: 'Jane Doe', domain: 'example.com' }))[0].json.found, true);
	assert.equal((await run({ resource: 'contact', operation: 'enrich', lookupBy: 'linkedin', linkedinUrl: 'linkedin.com/in/jane-doe-example' }))[0].json.found, true);
	assert.equal((await run({ resource: 'contact', operation: 'enrich', lookupBy: 'email', email: 'nobody@example.com' }))[0].json.found, false);
	assert.equal((await run({ resource: 'company', operation: 'enrich', companyLookupBy: 'domain', domain: 'example.com' }))[0].json.found, true);
	assert.equal((await run({ resource: 'contact', operation: 'getAtCompany', companyId: '1001', returnAll: false, limit: 3 })).length, 3);
	const saved = await run({ resource: 'savedSearch', operation: 'list' });
	assert.ok(saved.length > 0);
	assert.ok((await run({ resource: 'savedSearch', operation: 'getNewContacts', savedSearch: saved[0].json.id, returnAll: false, limit: 2 })).length > 0);
});

test('account: usage and the filter catalog', async () => {
	assert.ok((await run({ resource: 'account', operation: 'getUsage' }))[0].json.credits);
	assert.ok((await run({ resource: 'account', operation: 'getFilters' })).length > 0);
});

test('errors are clear, and Continue On Fail keeps the other items', async () => {
	await assert.rejects(run({ resource: 'contact', operation: 'search', limit: 1 }, { key: 'wrong' }), /Your FSOME API key was refused/);
	await assert.rejects(run({ resource: 'contact', operation: 'search', limit: 1 }, { key: 'limited-key' }), /Try again in 1 seconds/);
	await assert.rejects(run({ resource: 'contact', operation: 'search', limit: 1, filtersJson: '{bad' }), /not valid JSON/);
	const rows = await run({ resource: 'contact', operation: 'get', id: 'x' }, { keepGoing: true, items: [{ json: {} }, { json: {} }] });
	assert.equal(rows.length, 2);
	assert.ok(rows.every((r) => r.json.error));
});

for (const event of ['fundingRound', 'acquisition', 'leadershipChange', 'savedSearch']) {
	test(`trigger ${event}: starts quietly, gives a new record once`, async () => {
		await reset();
		const params = { event, savedSearch: '1' };
		if (event === 'savedSearch') params.savedSearch = String((await run({ resource: 'savedSearch', operation: 'list' }))[0].json.id);
		const state = {};
		assert.equal(await poll(params, { state }), null, 'the first poll is the starting point');
		assert.equal(await poll(params, { state }), null, 'nothing new');
		await fetch(`${api.url}/__add`, { method: 'POST' });
		assert.equal((await poll(params, { state })).length, 1);
		assert.equal(await poll(params, { state }), null, 'not twice');
		assert.equal((await log()).filter((c) => c.body?.feed).at(-1).body.feed, 'n8n-wf-1-node-1');
	});
}

test('trigger: Fetch Test Event leaves the state alone and uses no feed', async () => {
	await reset();
	const state = {};
	assert.equal((await poll({ event: 'fundingRound' }, { mode: 'manual', state })).length, 3);
	assert.deepEqual(state, {});
	assert.ok((await log()).every((c) => !c.body?.feed));
});
