# n8n-nodes-fsome

Use [FSOME](https://fsome.com) in n8n. Find and enrich B2B contacts and companies, and start a workflow when a company raises money, is acquired or changes its leadership.

[Install](#install) · [API key](#get-an-api-key) · [Operations](#operations) · [Trigger](#fsome-trigger) · [Examples](#example-workflows)

## Install

In n8n open **Settings**, **Community Nodes**, **Install**, and enter `n8n-nodes-fsome`.

## Get an API key

1. Sign in at https://fsome.com. New accounts can start a 7-day trial with 1,000 contacts.
2. Open https://fsome.com/my-account#api-keys and create a key with read access.
3. In n8n add a credential of the type **FSOME API** and paste the key. n8n tests it at once; the test is free.

Records use the credits of your FSOME plan. **Count**, **Get Usage** and **Get Filter Catalog** are free.

## Operations

| Resource | Operations |
|---|---|
| Contact | Search, Count, Get, Enrich, Get Many at Company |
| Company | Search, Count, Get, Enrich |
| Person (founders, executives, investors) | Search, Count, Get |
| Funding Round, Acquisition, Investment, News, Leadership Change | Search, Count, Get |
| Saved Search | List, Get New Contacts |
| Account | Get Usage, Get Filter Catalog |

- **Enrich** finds a contact by work email, by LinkedIn URL, or by name and company domain. It finds a company by website or LinkedIn URL. When there is no match, the item has `found: false` and no credit is used.
- **Filters** has the common filters. **Filters (JSON)** takes any other filter in the [API docs](https://fsome.com/api-docs), for example `{"revenue_usd": {"min": 1000000}}`.
- **Return All** reads every page. Check the size with **Count** first, because each record uses a credit.

## FSOME Trigger

Events: **New Funding Round**, **New Acquisition**, **New Leadership Change**, **New Contact in Saved Search**.

The trigger starts with records that FSOME adds after you turn the workflow on, and gives each one once. **Fetch Test Event** shows the latest records without changing where the live workflow is.

## Example workflows

**New Series A rounds into a Google Sheet**

1. **FSOME Trigger**: event New Funding Round, filter Round Types `series_a`, every hour.
2. **Google Sheets**: Append Row with `company_name`, `amount_usd`, `announced_on` and `lead_investors`.

**Enrich a list of emails**

1. **Google Sheets**: Get Rows, with a column `email`.
2. **FSOME**: Contact, Enrich, Look Up By Work Email, value `{{ $json.email }}`.
3. **If**: `{{ $json.found }}` is true.
4. **Google Sheets**: Update Row with `name`, `job_title`, `company_name` and `mobile`.

## Errors

| Message | What to do |
|---|---|
| Your FSOME API key was refused | Copy the key again from My account, API keys |
| Try again in ... seconds | You reached a limit. Turn on **Retry On Fail** in the node settings |

## Resources

- [FSOME API docs](https://fsome.com/api-docs)
- [n8n community nodes](https://docs.n8n.io/integrations/community-nodes/)
- Support: support@fsome.com

## License

[MIT](LICENSE.md)
