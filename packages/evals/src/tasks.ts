export type EvalTaskCategory =
  | 'single_step'
  | 'cross_server_join'
  | 'pagination_loop'
  | 'large_payload_filter';

export interface EvalToolStep {
  server: string;
  tool: string;
  args: Record<string, unknown>;
}

export interface EvalTask {
  id: string;
  category: EvalTaskCategory;
  title: string;
  /** Keywords the LLM passes to discover() or deferred tool search */
  discoveryQueries: string[];
  /** Step-by-step tool calls used by Raw MCP, Naive Meta-Tool, and Deferred Tool Search */
  steps: EvalToolStep[];
  /**
   * Optional Code Mode script run via `run_code` in mcpgate v2.
   * For simple 1-step tasks, omitting this uses `call_tool` (or pinned tool) directly.
   */
  codeModeScript?: string;
  /** Verifies that mcpgate v2's final returned payload matches the expected answer */
  verify: (result: unknown) => boolean;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function buildSingleStepTasks(): EvalTask[] {
  const tasks: EvalTask[] = [
    {
      id: 'single-01',
      category: 'single_step',
      title: 'Fetch pull request #42 metadata and review decision',
      discoveryQueries: ['pull request metadata'],
      steps: [
        {
          server: 'github',
          tool: 'get_pull_request',
          args: { owner: 'acme', repo: 'platform', pull_number: 42 },
        },
      ],
      verify: (res) => asRecord(res)?.review_decision === 'APPROVED',
    },
    {
      id: 'single-02',
      category: 'single_step',
      title: 'List Postgres public schema tables and sizes',
      discoveryQueries: ['postgres list tables'],
      steps: [{ server: 'postgres', tool: 'list_tables', args: { schema: 'public' } }],
      verify: (res) => Array.isArray(asRecord(res)?.tables),
    },
    {
      id: 'single-03',
      category: 'single_step',
      title: 'Inspect orders table bloat and scan stats',
      discoveryQueries: ['postgres table stats bloat'],
      steps: [{ server: 'postgres', tool: 'get_table_stats', args: { table: 'orders' } }],
      verify: (res) => asRecord(res)?.table === 'orders',
    },
    {
      id: 'single-04',
      category: 'single_step',
      title: 'Explain slow orders query execution plan',
      discoveryQueries: ['postgres explain query plan'],
      steps: [
        {
          server: 'postgres',
          tool: 'explain_query',
          args: { sql: 'SELECT * FROM orders WHERE tenant_id = $1' },
        },
      ],
      verify: (res) => asRecord(asRecord(res)?.plan)?.node_type === 'Seq Scan',
    },
    {
      id: 'single-05',
      category: 'single_step',
      title: 'Check Postgres streaming replication lag',
      discoveryQueries: ['postgres replication status lag'],
      steps: [
        { server: 'postgres', tool: 'get_replication_status', args: { include_slots: true } },
      ],
      verify: (res) => Array.isArray(asRecord(res)?.replicas),
    },
    {
      id: 'single-06',
      category: 'single_step',
      title: 'Check Sentry release health for v2.4.0',
      discoveryQueries: ['sentry release health crash free'],
      steps: [
        {
          server: 'sentry',
          tool: 'get_release_health',
          args: { project: 'checkout-api', release: 'v2.4.0' },
        },
      ],
      verify: (res) => asRecord(res)?.release === 'v2.4.0',
    },
    {
      id: 'single-07',
      category: 'single_step',
      title: 'Fetch Sentry APM throughput percentiles',
      discoveryQueries: ['sentry throughput p95 latency'],
      steps: [
        { server: 'sentry', tool: 'get_throughput_stats', args: { project: 'checkout-api' } },
      ],
      verify: (res) => typeof asRecord(res)?.p95_ms === 'number',
    },
    {
      id: 'single-08',
      category: 'single_step',
      title: 'Inspect Sentry stacktrace for SEN-1000',
      discoveryQueries: ['sentry stacktrace frames'],
      steps: [{ server: 'sentry', tool: 'get_stacktrace', args: { issue_id: 'SEN-1000' } }],
      verify: (res) => Array.isArray(asRecord(res)?.frames),
    },
    {
      id: 'single-09',
      category: 'single_step',
      title: 'Verify SendKit domain SPF/DKIM/DMARC status',
      discoveryQueries: ['sendkit list domains dmarc'],
      steps: [{ server: 'sendkit', tool: 'list_domains', args: {} }],
      verify: (res) => Array.isArray(asRecord(res)?.domains),
    },
    {
      id: 'single-10',
      category: 'single_step',
      title: 'List open Dependabot vulnerability alerts',
      discoveryQueries: ['github dependabot vulnerability alerts'],
      steps: [
        {
          server: 'github',
          tool: 'list_dependabot_alerts',
          args: { owner: 'acme', repo: 'platform' },
        },
      ],
      verify: (res) => Array.isArray(asRecord(res)?.alerts),
    },
  ];
  return tasks;
}

function buildCrossServerJoinTasks(): EvalTask[] {
  const tasks: EvalTask[] = [];
  for (let i = 1; i <= 20; i += 1) {
    const mode = i % 4;
    if (mode === 1) {
      tasks.push({
        id: `join-${String(i).padStart(2, '0')}`,
        category: 'cross_server_join',
        title: `Trace Sentry regression #${i} to suspect GitHub commit and PR`,
        discoveryQueries: ['sentry regressions suspect commits', 'github get commit pull request'],
        steps: [
          { server: 'sentry', tool: 'list_regressions', args: { project: 'checkout-api' } },
          { server: 'sentry', tool: 'list_suspect_commits', args: { issue_id: 'SEN-1000' } },
          {
            server: 'github',
            tool: 'get_commit',
            args: { owner: 'acme', repo: 'platform', ref: 'a1b2c3d' },
          },
          {
            server: 'github',
            tool: 'get_pull_request',
            args: { owner: 'acme', repo: 'platform', pull_number: 42 },
          },
        ],
        codeModeScript: `
          const reg = await mcp.sentry.list_regressions({ project: 'checkout-api' });
          const top = reg.regressions[0];
          const suspects = await mcp.sentry.list_suspect_commits({ issue_id: top.issue_id });
          const commit = await mcp.github.get_commit({ owner: 'acme', repo: 'platform', ref: suspects.commits[0].sha });
          const pr = await mcp.github.get_pull_request({ owner: 'acme', repo: 'platform', pull_number: commit.pull_number });
          return {
            issue_id: top.issue_id,
            commit_sha: commit.sha,
            author: commit.author,
            pr_number: pr.number,
            review_decision: pr.review_decision
          };
        `,
        verify: (res) => {
          const r = asRecord(res);
          return r?.issue_id === 'SEN-1000' && r?.pr_number === 42 && r?.author === 'alice';
        },
      });
    } else if (mode === 2) {
      tasks.push({
        id: `join-${String(i).padStart(2, '0')}`,
        category: 'cross_server_join',
        title: `Correlate GitHub issue #${i} with Postgres slow queries and table bloat`,
        discoveryQueries: ['github get issue', 'postgres slow queries table stats'],
        steps: [
          {
            server: 'github',
            tool: 'get_issue',
            args: { owner: 'acme', repo: 'platform', issue_number: i },
          },
          { server: 'postgres', tool: 'get_slow_queries', args: { min_mean_ms: 100 } },
          { server: 'postgres', tool: 'get_table_stats', args: { table: 'orders' } },
        ],
        codeModeScript: `
          const issue = await mcp.github.get_issue({ owner: 'acme', repo: 'platform', issue_number: ${i} });
          const slow = await mcp.postgres.get_slow_queries({ min_mean_ms: 100 });
          const worst = slow.queries.reduce((a, b) => (b.mean_exec_time_ms > a.mean_exec_time_ms ? b : a));
          const stats = await mcp.postgres.get_table_stats({ table: worst.table });
          return {
            issue_number: issue.number,
            slowest_table: worst.table,
            max_mean_ms: worst.mean_exec_time_ms,
            bloat_ratio: stats.bloat_ratio
          };
        `,
        verify: (res) => {
          const r = asRecord(res);
          return (
            r?.issue_number === i &&
            typeof r?.max_mean_ms === 'number' &&
            typeof r?.bloat_ratio === 'number'
          );
        },
      });
    } else if (mode === 3) {
      tasks.push({
        id: `join-${String(i).padStart(2, '0')}`,
        category: 'cross_server_join',
        title: `Join Sentry release health with GitHub releases and Dependabot alerts (#${i})`,
        discoveryQueries: ['github releases dependabot', 'sentry release health throughput'],
        steps: [
          { server: 'github', tool: 'list_releases', args: { owner: 'acme', repo: 'platform' } },
          {
            server: 'sentry',
            tool: 'get_release_health',
            args: { project: 'checkout-api', release: 'v2.4.0' },
          },
          {
            server: 'sentry',
            tool: 'get_throughput_stats',
            args: { project: 'checkout-api' },
          },
          {
            server: 'github',
            tool: 'list_dependabot_alerts',
            args: { owner: 'acme', repo: 'platform' },
          },
        ],
        codeModeScript: `
          const rels = await mcp.github.list_releases({ owner: 'acme', repo: 'platform' });
          const latest = rels.releases[0].tag;
          const [health, perf, sec] = await Promise.all([
            mcp.sentry.get_release_health({ project: 'checkout-api', release: latest }),
            mcp.sentry.get_throughput_stats({ project: 'checkout-api' }),
            mcp.github.list_dependabot_alerts({ owner: 'acme', repo: 'platform' }),
          ]);
          const criticalOrHigh = sec.alerts.filter((a) => a.severity === 'critical' || a.severity === 'high').length;
          return {
            release: latest,
            crash_free_sessions: health.crash_free_sessions,
            p95_ms: perf.p95_ms,
            high_alerts: criticalOrHigh
          };
        `,
        verify: (res) => {
          const r = asRecord(res);
          return r?.release === 'v2.4.0' && r?.high_alerts === 2 && r?.p95_ms === 318;
        },
      });
    } else {
      tasks.push({
        id: `join-${String(i).padStart(2, '0')}`,
        category: 'cross_server_join',
        title: `Cross-check Postgres tenant revenue risk against SendKit delivery health (#${i})`,
        discoveryQueries: ['postgres query readonly', 'sendkit domains suppressions'],
        steps: [
          {
            server: 'postgres',
            tool: 'query_readonly',
            args: { sql: 'SELECT tenant_id, failed_orders, revenue_at_risk_usd FROM risk_view' },
          },
          { server: 'sendkit', tool: 'list_domains', args: {} },
          { server: 'sendkit', tool: 'list_suppressions', args: {} },
        ],
        codeModeScript: `
          const [risk, domains, suppressions] = await Promise.all([
            mcp.postgres.query_readonly({ sql: 'SELECT tenant_id, failed_orders, revenue_at_risk_usd FROM risk_view' }),
            mcp.sendkit.list_domains({}),
            mcp.sendkit.list_suppressions({}),
          ]);
          const totalRiskUsd = risk.rows.reduce((sum, row) => sum + row.revenue_at_risk_usd, 0);
          const unverifiedDmarc = domains.domains.filter((d) => !d.dmarc).map((d) => d.domain);
          return {
            total_risk_usd: totalRiskUsd,
            unverified_dmarc: unverifiedDmarc,
            suppression_count: suppressions.suppressions.length
          };
        `,
        verify: (res) => {
          const r = asRecord(res);
          return r?.total_risk_usd === 29400 && r?.suppression_count === 2;
        },
      });
    }
  }
  return tasks;
}

function buildPaginationLoopTasks(): EvalTask[] {
  const tasks: EvalTask[] = [];
  for (let i = 1; i <= 15; i += 1) {
    const kind = i % 5;
    if (kind === 1) {
      tasks.push({
        id: `page-${String(i).padStart(2, '0')}`,
        category: 'pagination_loop',
        title: `Paginate 3 pages of GitHub issues and count open P0 backend bugs (#${i})`,
        discoveryQueries: ['github list issues pagination'],
        steps: [
          {
            server: 'github',
            tool: 'list_issues',
            args: { owner: 'acme', repo: 'platform', page: 1 },
          },
          {
            server: 'github',
            tool: 'list_issues',
            args: { owner: 'acme', repo: 'platform', page: 2 },
          },
          {
            server: 'github',
            tool: 'list_issues',
            args: { owner: 'acme', repo: 'platform', page: 3 },
          },
        ],
        codeModeScript: `
          let openP0 = 0;
          let total = 0;
          for (let page = 1; page <= 3; page += 1) {
            const res = await mcp.github.list_issues({ owner: 'acme', repo: 'platform', page });
            for (const item of res.items) {
              total += 1;
              if (item.state === 'open' && item.labels.includes('p0')) {
                openP0 += 1;
              }
            }
          }
          return { total_scanned: total, open_p0_count: openP0 };
        `,
        verify: (res) => {
          const r = asRecord(res);
          return r?.total_scanned === 30 && r?.open_p0_count === 8;
        },
      });
    } else if (kind === 2) {
      tasks.push({
        id: `page-${String(i).padStart(2, '0')}`,
        category: 'pagination_loop',
        title: `Paginate 3 pages of GitHub workflow runs and summarize failure rate (#${i})`,
        discoveryQueries: ['github list workflow runs'],
        steps: [
          {
            server: 'github',
            tool: 'list_workflow_runs',
            args: { owner: 'acme', repo: 'platform', page: 1 },
          },
          {
            server: 'github',
            tool: 'list_workflow_runs',
            args: { owner: 'acme', repo: 'platform', page: 2 },
          },
          {
            server: 'github',
            tool: 'list_workflow_runs',
            args: { owner: 'acme', repo: 'platform', page: 3 },
          },
        ],
        codeModeScript: `
          let total = 0;
          let failures = 0;
          let totalDuration = 0;
          for (let page = 1; page <= 3; page += 1) {
            const res = await mcp.github.list_workflow_runs({ owner: 'acme', repo: 'platform', page });
            for (const run of res.workflow_runs) {
              total += 1;
              totalDuration += run.duration_seconds;
              if (run.conclusion === 'failure') failures += 1;
            }
          }
          return { total, failures, avg_duration_sec: Math.round(totalDuration / total) };
        `,
        verify: (res) => {
          const r = asRecord(res);
          return r?.total === 30 && r?.failures === 12;
        },
      });
    } else if (kind === 3) {
      tasks.push({
        id: `page-${String(i).padStart(2, '0')}`,
        category: 'pagination_loop',
        title: `Paginate 3 pages of Sentry issues and aggregate fatal event volume (#${i})`,
        discoveryQueries: ['sentry list issues'],
        steps: [
          { server: 'sentry', tool: 'list_issues', args: { project: 'checkout-api', page: 1 } },
          { server: 'sentry', tool: 'list_issues', args: { project: 'checkout-api', page: 2 } },
          { server: 'sentry', tool: 'list_issues', args: { project: 'checkout-api', page: 3 } },
        ],
        codeModeScript: `
          let fatalCount = 0;
          let fatalEvents = 0;
          for (let page = 1; page <= 3; page += 1) {
            const res = await mcp.sentry.list_issues({ project: 'checkout-api', page });
            for (const issue of res.issues) {
              if (issue.level === 'fatal') {
                fatalCount += 1;
                fatalEvents += issue.events_24h;
              }
            }
          }
          return { fatal_issues: fatalCount, fatal_events_24h: fatalEvents };
        `,
        verify: (res) => {
          const r = asRecord(res);
          return (
            r?.fatal_issues === 12 &&
            typeof r?.fatal_events_24h === 'number' &&
            r.fatal_events_24h > 0
          );
        },
      });
    } else if (kind === 4) {
      tasks.push({
        id: `page-${String(i).padStart(2, '0')}`,
        category: 'pagination_loop',
        title: `Paginate 3 pages of Postgres customer records and compute past-due MRR (#${i})`,
        discoveryQueries: ['postgres customer records'],
        steps: [
          { server: 'postgres', tool: 'get_customer_records', args: { page: 1 } },
          { server: 'postgres', tool: 'get_customer_records', args: { page: 2 } },
          { server: 'postgres', tool: 'get_customer_records', args: { page: 3 } },
        ],
        codeModeScript: `
          let pastDueCount = 0;
          let pastDueMrr = 0;
          for (let page = 1; page <= 3; page += 1) {
            const res = await mcp.postgres.get_customer_records({ page });
            for (const row of res.records) {
              if (row.status === 'past_due') {
                pastDueCount += 1;
                pastDueMrr += row.mrr_usd;
              }
            }
          }
          return { past_due_accounts: pastDueCount, past_due_mrr_usd: pastDueMrr };
        `,
        verify: (res) => {
          const r = asRecord(res);
          return (
            r?.past_due_accounts === 15 &&
            typeof r?.past_due_mrr_usd === 'number' &&
            r.past_due_mrr_usd > 0
          );
        },
      });
    } else {
      tasks.push({
        id: `page-${String(i).padStart(2, '0')}`,
        category: 'pagination_loop',
        title: `Paginate 3 pages of GitHub pull requests and rank authors by additions (#${i})`,
        discoveryQueries: ['github list pull requests'],
        steps: [
          {
            server: 'github',
            tool: 'list_pull_requests',
            args: { owner: 'acme', repo: 'platform', page: 1 },
          },
          {
            server: 'github',
            tool: 'list_pull_requests',
            args: { owner: 'acme', repo: 'platform', page: 2 },
          },
          {
            server: 'github',
            tool: 'list_pull_requests',
            args: { owner: 'acme', repo: 'platform', page: 3 },
          },
        ],
        codeModeScript: `
          const byAuthor = {};
          let scanned = 0;
          for (let page = 1; page <= 3; page += 1) {
            const res = await mcp.github.list_pull_requests({ owner: 'acme', repo: 'platform', page });
            for (const pr of res.items) {
              scanned += 1;
              byAuthor[pr.author] = (byAuthor[pr.author] || 0) + pr.additions;
            }
          }
          return { scanned_prs: scanned, additions_by_author: byAuthor };
        `,
        verify: (res) => {
          const r = asRecord(res);
          return r?.scanned_prs === 36 && asRecord(r?.additions_by_author) !== null;
        },
      });
    }
  }
  return tasks;
}

function buildLargePayloadFilterTasks(): EvalTask[] {
  const tasks: EvalTask[] = [];
  for (let i = 1; i <= 15; i += 1) {
    const kind = i % 5;
    if (kind === 1) {
      tasks.push({
        id: `large-${String(i).padStart(2, '0')}`,
        category: 'large_payload_filter',
        title: `Extract only [ERROR] signatures from 260-line GitHub Actions workflow log (#${i})`,
        discoveryQueries: ['github workflow logs'],
        steps: [
          {
            server: 'github',
            tool: 'get_workflow_logs',
            args: { owner: 'acme', repo: 'platform', run_id: 5000 + i },
          },
        ],
        codeModeScript: `
          const res = await mcp.github.get_workflow_logs({ owner: 'acme', repo: 'platform', run_id: ${5000 + i} });
          const raw = res.handle ? await handles.read(res.handle) : res;
          const lines = raw.log_text.split('\\n').filter((line) => line.includes('[ERROR]'));
          return { run_id: ${5000 + i}, error_count: lines.length, errors: lines };
        `,
        verify: (res) => {
          const r = asRecord(res);
          return r?.error_count === 3 && Array.isArray(r?.errors);
        },
      });
    } else if (kind === 2) {
      tasks.push({
        id: `large-${String(i).padStart(2, '0')}`,
        category: 'large_payload_filter',
        title: `Aggregate regional distribution across 100 Sentry events without dumping stacktraces (#${i})`,
        discoveryQueries: ['sentry list issue events'],
        steps: [
          {
            server: 'sentry',
            tool: 'list_issue_events',
            args: { issue_id: 'SEN-1000', page: 1, limit: 100 },
          },
        ],
        codeModeScript: `
          const res = await mcp.sentry.list_issue_events({ issue_id: 'SEN-1000', page: 1, limit: 100 });
          const raw = res.handle ? await handles.read(res.handle) : res;
          const byRegion = {};
          for (const evt of raw.events) {
            byRegion[evt.region] = (byRegion[evt.region] || 0) + 1;
          }
          return { total_events: raw.events.length, by_region: byRegion };
        `,
        verify: (res) => {
          const r = asRecord(res);
          return r?.total_events === 100 && asRecord(r?.by_region)?.['us-east-1'] === 34;
        },
      });
    } else if (kind === 3) {
      tasks.push({
        id: `large-${String(i).padStart(2, '0')}`,
        category: 'large_payload_filter',
        title: `Filter 120 sampled Postgres rows for failed orders and sum amount (#${i})`,
        discoveryQueries: ['postgres sample rows'],
        steps: [
          {
            server: 'postgres',
            tool: 'sample_rows',
            args: { table: 'orders', limit: 120 },
          },
        ],
        codeModeScript: `
          const res = await mcp.postgres.sample_rows({ table: 'orders', limit: 120 });
          const raw = res.handle ? await handles.read(res.handle) : res;
          let failedCount = 0;
          let failedCents = 0;
          for (const row of raw.rows) {
            if (row.status === 'failed') {
              failedCount += 1;
              failedCents += row.amount_cents;
            }
          }
          return { scanned: raw.rows.length, failed_count: failedCount, failed_cents: failedCents };
        `,
        verify: (res) => {
          const r = asRecord(res);
          return r?.scanned === 120 && r?.failed_count === 18;
        },
      });
    } else if (kind === 4) {
      tasks.push({
        id: `large-${String(i).padStart(2, '0')}`,
        category: 'large_payload_filter',
        title: `Extract only degraded services from 60-row Playwright scraped status table (#${i})`,
        discoveryQueries: ['playwright scrape table'],
        steps: [
          {
            server: 'playwright',
            tool: 'scrape_table',
            args: { url: 'https://status.vendor.example/services' },
          },
        ],
        codeModeScript: `
          const res = await mcp.playwright.scrape_table({ url: 'https://status.vendor.example/services' });
          const raw = res.handle ? await handles.read(res.handle) : res;
          const degraded = raw.rows
            .filter((row) => row.status === 'degraded')
            .map((row) => ({ service: row.service, region: row.region, p95_ms: row.p95_ms }));
          return { total_services: raw.rows.length, degraded_count: degraded.length, degraded };
        `,
        verify: (res) => {
          const r = asRecord(res);
          return r?.total_services === 60 && r?.degraded_count === 7;
        },
      });
    } else {
      tasks.push({
        id: `large-${String(i).padStart(2, '0')}`,
        category: 'large_payload_filter',
        title: `Isolate HTTP 503 network failures & browser console errors from Playwright telemetry (#${i})`,
        discoveryQueries: ['playwright network requests console logs'],
        steps: [
          {
            server: 'playwright',
            tool: 'get_network_requests',
            args: { url: 'https://app.acme.example/checkout' },
          },
          {
            server: 'playwright',
            tool: 'get_console_logs',
            args: { url: 'https://app.acme.example/checkout', level: 'all' },
          },
        ],
        codeModeScript: `
          const [netRes, logRes] = await Promise.all([
            mcp.playwright.get_network_requests({ url: 'https://app.acme.example/checkout' }),
            mcp.playwright.get_console_logs({ url: 'https://app.acme.example/checkout', level: 'all' }),
          ]);
          const net = netRes.handle ? await handles.read(netRes.handle) : netRes;
          const logs = logRes.handle ? await handles.read(logRes.handle) : logRes;
          const failedReqs = net.requests.filter((r) => r.status >= 500);
          const consoleErrors = logs.entries.filter((e) => e.level === 'error');
          return {
            failed_requests: failedReqs.length,
            console_errors: consoleErrors.length,
            first_error: consoleErrors[0]?.message ?? null
          };
        `,
        verify: (res) => {
          const r = asRecord(res);
          return r?.failed_requests === 8 && r?.console_errors === 6;
        },
      });
    }
  }
  return tasks;
}

export function buildEvaluationTasks(): EvalTask[] {
  return [
    ...buildSingleStepTasks(),
    ...buildCrossServerJoinTasks(),
    ...buildPaginationLoopTasks(),
    ...buildLargePayloadFilterTasks(),
  ];
}
