interface FootprintCoverageInfo {
  candles: number;
  recorded: number;
  estimated: number;
  quoteShare: number;
}

export function FootprintCoverage({ candles, recorded, estimated, quoteShare }: FootprintCoverageInfo) {
  const covered = recorded + estimated;
  let source = 'No footprint data';
  if (recorded && estimated) source = 'Mixed tick / 1m data';
  else if (recorded) source = 'Recorded ticks';
  else if (estimated) source = 'Estimated from 1m';

  return (
    <details data-tv-ui className="relative text-[11px] text-[#d1d4dc]">
      <summary
        aria-label={`Footprint coverage: ${source}`}
        className="w-fit cursor-pointer rounded border border-[#363a45] bg-[#1e222d] px-2 py-0.5 hover:bg-[#2a2e39]"
      >
        {source}
      </summary>
      <div className="absolute right-0 top-full z-20 mt-1 w-60 max-w-[calc(100vw-4rem)] space-y-1 rounded border border-[#363a45] bg-[#1e222d] p-2 leading-snug shadow-lg">
        <p>{covered} of {candles} loaded candles covered.</p>
        {recorded > 0 && (
          <p>
            Recorded ticks (blue outline) cover {recorded} candles. Volume is measured per ~1 second.
            Buy/sell side uses the bid/ask for {Math.round(quoteShare * 100)}% of recorded volume and price direction for the rest.
          </p>
        )}
        {estimated > 0 && <p>{estimated} candles use estimates from 1-minute bars.</p>}
        {covered > 0 && <p>Zoom in to read individual price rows.</p>}
      </div>
    </details>
  );
}
