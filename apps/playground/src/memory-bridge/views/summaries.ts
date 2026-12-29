import type { NamedViewConfig } from "docblocks-react-ui";

function pruneViewSummaries(config: NamedViewConfig, columns: ReadonlyArray<{ id: string }>): NamedViewConfig {
  const { summaries } = config.grid;
  if (!summaries?.length) return config;
  const known = new Set(columns.map(({ id }) => id));
  const kept = summaries.filter(({ columnId }) => known.has(columnId));
  return kept.length === summaries.length ? config : { ...config, grid: { ...config.grid, summaries: kept } };
}

export { pruneViewSummaries };
