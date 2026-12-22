import type { FinOpsSnapshot } from '../types';

interface FinOpsHeroProps {
  metrics: FinOpsSnapshot | null;
}

function fmt(n: number): string {
  return n.toLocaleString('en-US');
}

function usdSaved(tokens: number): string {
  const usd = (tokens / 1_000_000) * 3;
  if (usd > 0 && usd < 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(2)}`;
}

export function FinOpsHero({ metrics }: FinOpsHeroProps) {
  const baseline = metrics?.baselineSchemaTokens ?? 0;
  const exposed = metrics?.exposedSchemaTokens ?? 0;
  const pct = metrics?.schemaSavingsPercent ?? 0;
  const codeSaved = metrics?.metrics.intermediateTokensSaved ?? 0;
  const offloadSaved = metrics?.metrics.offloadTokensSaved ?? 0;
  const blocked = metrics?.metrics.blockedThreats ?? 0;
  const p95 = metrics?.metrics.p95DurationMs ?? 0;
  const exposedRatio = baseline > 0 ? Math.max(2, Math.min(100, (exposed / baseline) * 100)) : 0;

  return (
    <section className="grid grid-cols-1 gap-4 md:grid-cols-12">
      <div className="panel-frame stagger-1 rounded-xl p-5 md:col-span-5">
        <div className="flex items-center justify-between text-xs uppercase tracking-[0.16em] text-[#7D899B]">
          <span>Upfront Schema Compression</span>
          <span className="font-mono-code text-[#10F29A]">
            {metrics?.totalTools ?? 0} indexed tools
          </span>
        </div>
        <div className="mt-3 flex items-baseline gap-3">
          <span className="font-mono-code text-4xl font-semibold tracking-tight text-[#10F29A]">
            {pct > 0 ? `-${pct.toFixed(1)}%` : '0%'}
          </span>
          <span className="font-mono-code text-xs text-[#9BA7B8]">
            {fmt(baseline)} → {fmt(exposed)} tok/turn
          </span>
        </div>
        <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-[#1C2430]">
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#10F29A] to-[#38BDF8] transition-all duration-500"
            style={{ width: `${Math.max(4, 100 - exposedRatio)}%` }}
          />
        </div>
        <div className="mt-2 flex justify-between font-mono-code text-[11px] text-[#7D899B]">
          <span>Saves {fmt(metrics?.schemaTokensSaved ?? 0)} tok/turn</span>
          <span>{usdSaved((metrics?.schemaTokensSaved ?? 0) * 100)} / 100 turns</span>
        </div>
      </div>

      <div className="panel-frame stagger-2 rounded-xl p-5 md:col-span-3">
        <div className="text-xs uppercase tracking-[0.16em] text-[#7D899B]">
          Wasm Code-Mode Savings
        </div>
        <div className="mt-3 font-mono-code text-3xl font-semibold text-[#E6EDF3]">
          {fmt(codeSaved)}
          <span className="ml-1.5 text-sm font-normal text-[#7D899B]">tok</span>
        </div>
        <div className="mt-3 flex items-center justify-between font-mono-code text-xs text-[#7D899B]">
          <span>{metrics?.metrics.codeModeCalls ?? 0} Wasm runs</span>
          <span className="text-[#38BDF8]">0 LLM RAM leak</span>
        </div>
      </div>

      <div className="panel-frame stagger-3 rounded-xl p-5 md:col-span-2">
        <div className="text-xs uppercase tracking-[0.16em] text-[#7D899B]">@Handle Offload</div>
        <div className="mt-3 font-mono-code text-3xl font-semibold text-[#E6EDF3]">
          {fmt(offloadSaved)}
          <span className="ml-1.5 text-sm font-normal text-[#7D899B]">tok</span>
        </div>
        <div className="mt-3 font-mono-code text-xs text-[#7D899B]">
          {metrics?.metrics.inspectHandleCalls ?? 0} slices · {usdSaved(offloadSaved)}
        </div>
      </div>

      <div className="panel-frame stagger-4 rounded-xl p-5 md:col-span-2">
        <div className="text-xs uppercase tracking-[0.16em] text-[#7D899B]">Firewall &amp; p95</div>
        <div className="mt-3 flex items-baseline gap-2">
          <span
            className={`font-mono-code text-3xl font-semibold ${
              blocked > 0 ? 'text-[#FF3B5C]' : 'text-[#10F29A]'
            }`}
          >
            {blocked}
          </span>
          <span className="font-mono-code text-xs text-[#7D899B]">blocked</span>
        </div>
        <div className="mt-3 font-mono-code text-xs text-[#7D899B]">
          p95 overhead <span className="text-[#E6EDF3]">{p95}ms</span>
        </div>
      </div>
    </section>
  );
}
