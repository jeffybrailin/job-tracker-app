# Email tracking performance (Jan 1, 2027)

The production Email tracking route previously waited for five unrelated dashboard
queries (applications, fresh job count, ATS analyses, email events, status history)
and the sidebar automatically prefetched every destination. Only recruitment
events and existing background integration status are now queried, independently
streamed behind the static header and skeletons. The request-scoped React cache
deduplicates verified Supabase auth in the dashboard and child components; no
cross-user database cache or authentication bypass is used. Sidebar navigation
is still client-side; eager speculative authenticated prefetch is disabled.
The public configuration-only readiness route bypasses authentication work.
The legacy paste/import UI and token exposure are removed; the existing Apps
Script background mechanism and API endpoints are retained. Direct Gmail OAuth
remains in the separate private preview.

## Controlled performance measurement
Two production builds (before: e00397f; after: this change), local loopback
Supabase fixture, synthetic authenticated browser, warmed route, five repeated
full page navigations. Injected server delays: 160 ms auth requests, 180 ms normal
DB query, 1,000 ms jobs/status-history query. Measured elapsed from navigation
start until heading and real recruitment list available (skeleton did not count).

| Metric | Before median | After median |
| --- | ---: | ---: |
| Heading visible | 1,591 ms | 530 ms |
| Real mail content visible | 1,600 ms | 825 ms |
| Auth user requests | 23 | 2 |
| DB requests (page and speculative requests) | 5 | 2 |

All five optimized full-content samples: 811, 862, 836, 824, 825 ms.
These are fixture timings under the stated artificial latency, not real-user
production timings. Results vary with network, server region, user data, database
and cold starts. The target is <2 seconds for normal navigation; an authenticated
hosted measurement is needed to verify that target on Jeffy's actual connection.
