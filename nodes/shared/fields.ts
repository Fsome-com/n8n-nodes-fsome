import type { INodeProperties } from 'n8n-workflow';

const text = (displayName: string, name: string, placeholder: string, description: string): INodeProperties => ({
	displayName,
	name,
	type: 'string',
	default: '',
	placeholder,
	description,
});

const yes = (displayName: string, name: string, description: string): INodeProperties => ({
	displayName,
	name,
	type: 'boolean',
	default: false,
	description,
});

const period = (displayName: string, name: string): INodeProperties => ({
	displayName,
	name,
	type: 'options',
	default: 'past30',
	options: [
		{ name: 'Past 2 Years', value: 'past2y' },
		{ name: 'Past 30 Days', value: 'past30' },
		{ name: 'Past 5 Years', value: 'past5y' },
		{ name: 'Past 90 Days', value: 'past90' },
		{ name: 'Past Year', value: 'past1y' },
	],
});

const employees: INodeProperties = {
	displayName: 'Employees',
	name: 'employees',
	type: 'fixedCollection',
	default: {},
	options: [
		{
			displayName: 'Range',
			name: 'range',
			values: [
				{ displayName: 'At Least', name: 'min', type: 'number', typeOptions: { minValue: 0 }, default: 0 },
				{ displayName: 'At Most', name: 'max', type: 'number', typeOptions: { minValue: 0 }, default: 0, description: 'Leave at 0 for no upper limit' },
			],
		},
	],
};

const industries = text('Industries', 'industries', 'Software, Fintech', 'Comma-separated');
const companyCountries = text('Company Countries', 'company_countries', 'United States, Germany', 'Comma-separated country names');
const investmentTypes = text('Round Types', 'investment_types', 'seed, series_a', 'Comma-separated');

/** Simple filters per resource. Every name is a filter of the API, so nothing has to be translated. */
export const FILTERS: Record<string, INodeProperties[]> = {
	contact: [
		companyCountries,
		text('Company Domains', 'company_domains', 'example.com', 'Comma-separated website domains'),
		text('Departments', 'departments', 'Sales, Marketing', 'Comma-separated'),
		employees,
		yes('Has Email', 'has_email', 'Whether to return only contacts with a work email'),
		yes('Has Mobile', 'has_mobile', 'Whether to return only contacts with a mobile number'),
		industries,
		text('Job Titles', 'job_titles', 'VP Sales, Head of Sales', 'Comma-separated. A title matches when it contains the words.'),
		text('Person Countries', 'person_countries', 'France, Spain', 'Comma-separated country names'),
		{
			displayName: 'Seniority Levels',
			name: 'levels',
			type: 'multiOptions',
			default: [],
			options: [
				{ name: 'Board Member', value: 'board' },
				{ name: 'C-Level', value: 'c_level' },
				{ name: 'Director', value: 'director' },
				{ name: 'Manager', value: 'manager' },
				{ name: 'Staff', value: 'staff' },
				{ name: 'VP', value: 'vp' },
			],
		},
	],
	company: [
		text('Countries', 'countries', 'United States, Germany', 'Comma-separated country names'),
		employees,
		industries,
		text('Keywords', 'keywords', 'robotics, warehouse', 'Comma-separated'),
		text('Name', 'name', 'Example Robotics', 'Name of the company'),
	],
	person: [
		text('Countries', 'countries', 'United States, Germany', 'Comma-separated country names'),
		text('Current Company', 'current_company', 'Example Robotics', 'Name of the company'),
		yes('Founders Only', 'founders', 'Whether to return only founders'),
		yes('Investors Only', 'investors', 'Whether to return only investors'),
		text('Name', 'name', 'Alex Rivera', 'Name of the person'),
		text('Title', 'title', 'Chief Executive', 'Title of the person'),
	],
	fundingRound: [
		period('Announced', 'announced_within'),
		companyCountries,
		text('Company Name', 'company_name', 'Example Robotics', 'Company that raised the money'),
		investmentTypes,
	],
	acquisition: [
		text('Acquired Company', 'acquiree_name', 'Example Analytics', 'Company that was bought'),
		text('Acquirer', 'acquirer_name', 'Example Holdings', 'Company that bought'),
		text('Acquirer Countries', 'acquirer_countries', 'United States, Germany', 'Comma-separated country names'),
		period('Announced', 'announced_within'),
	],
	investment: [
		period('Announced', 'announced_within'),
		text('Company Name', 'company_name', 'Example Robotics', 'Company that was funded'),
		text('Investor', 'investor_name', 'Example Ventures', 'Name of the investor'),
		yes('Lead Investors Only', 'lead_only', 'Whether to return only lead investments'),
		investmentTypes,
	],
	news: [
		text('Headline', 'title', 'raises', 'Words in the headline'),
		period('Published', 'published_within'),
		text('Publisher', 'publisher', 'Example News', 'Name of the publisher'),
	],
	leadershipChange: [
		{
			displayName: 'Change',
			name: 'changes',
			type: 'multiOptions',
			default: [],
			options: [
				{ name: 'Joined', value: 'joined' },
				{ name: 'Left', value: 'left' },
			],
		},
		period('Changed', 'changed_within'),
		companyCountries,
		text('Company Name', 'company_name', 'Example Robotics', 'Name of the company'),
		text('Title', 'title', 'Chief Revenue', 'Words in the title'),
	],
};
