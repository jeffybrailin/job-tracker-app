# Live job portal discovery (January 2027)

Grow Track has two distinct search surfaces. The employer catalog remains
the scheduled, provenance-checked ATS source registry. Live job portals uses
public read-only MCP searches at the time a signed-in member asks for jobs.
Provider results are not written to the shared catalog, interpreted as
employer-verified data, or added to its counts. Opening a posting is not
proof of application. The user may save a listing privately.

## Verified endpoints

- [Youth4work public MCP](https://blogs.youth4work.com/jobsearch/search-jobs-api-mcp/):
  `https://mcp.youth4work.com/public/mcp`; `search_jobs` only, no keys.
  India, up to 20 per page and 50 pages. Searches may return roles without stated
  experience even when experience=0. All listings retain the source link.
  [Connector terms](https://mcp.youth4work.com/terms): genuine job seeking,
  no bulk extraction or evasion. Public limits are 60 requests/minute per IP.
- [JobsForce India public MCP](https://jobsforceindia.com/developers):
  `https://jobsforceindia.com/mcp`; `search_jobs` only, no keys.
  India, 20 results per page, max 10 pages per query, provider-reported total
  is not a verified-open count. Agency postings have confidential employers
  and are clearly labeled. Restore original listing URL; no dataset resale,
  no long-term storage. Public endpoints and [terms](https://jobsforceindia.com/terms-of-service)
  allow bounded search. Do not auto-apply.

On Jan 2 both endpoints responded to initialize, tools/list and tools/call
live. Youth4work returned 20 results for software/experience 0 with more pages;
JobsForce India returned 189 provider-reported matches for software/fresher,
including agency listings. These are sample responses, not a permanent total.
The UI retrieves only the requested page and excludes malformed or expired
rows. Fresher mode additionally excludes senior titles and requires stated entry-level evidence, so a page may show fewer than 20 rows. Search sends role, city and requested filters, never account identifiers,
Gmail data or resume content. A short, bounded volatile cache coalesces
identical requests; instances back off on 429 or other provider failures.

## Other boards
LinkedIn and Naukri do not have an authorized job-reader integration configured.
Indeed requires an authorized partner integration. No scraping, paid actors,
cookie replay or unlicensed job dataset redistribution. Their links open the
respective sites. Other portal links are also external until a feed is licensed.
[LinkedIn developer docs](https://learn.microsoft.com/en-us/linkedin/talent/job-postings/api/overview)
[Indeed developer agreement](https://docs.indeed.com/legal-terms/developer-agreement)
[Jooble search API](https://in.jooble.org/api/about) requires a registered key
request and terms review; not connected.
Adzuna requires a commercial licence for a catalog behind login
([terms](https://developer.adzuna.com/docs/terms_of_service)); not configured.

This is not a claim to cover every Indian job. Each search has provider-specific
coverage and limits, and source availability may vary. A portal's own page is
authoritative for its current job details, eligibility and application.
