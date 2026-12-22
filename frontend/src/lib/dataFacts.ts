// Counts have different units even when a class has the same name. A missing
// dictionary is unknown. A present sparse dictionary lists only nonzero classes.
type Values = Record<string, unknown>;
const fields = [
  ["objects_by_class", "figure.axis.objects"],
  ["values_by_field", "figure.axis.values"],
  ["images_by_class", "figure.axis.images"],
] as const;
export function dataOverview(data: Values) {
  const splits = (data.splits ?? {}) as Record<string, Values>;
  const classes = (data.classes ?? []) as string[];
  const counted = fields.find(([field]) => Object.values(splits).some((x) => x[field] != null));
  const nonTest = Object.keys(splits).filter((s) => s !== "test");
  const rows = [...nonTest, "test"].map((split) => {
    const record = split === "test" ? (data.test as Values | undefined) : splits[split];
    const counts =
      split !== "test" && counted
        ? (record?.[counted[0]] as Record<string, number> | undefined)
        : undefined;
    return {
      split,
      images: typeof record?.images === "number" ? record.images : null,
      total: counts ? Object.values(counts).reduce((a, b) => a + b, 0) : null,
      counts,
    };
  });
  return {
    rows,
    classes,
    unit: counted?.[1],
    fields: counted?.[0] === "values_by_field",
    maxImages: Math.max(1, ...rows.map((r) => r.images ?? 0)),
    maxLabels: Math.max(1, ...rows.map((r) => r.total ?? 0)),
    perClass: classes.map((name) => ({
      name,
      counts: rows
        .filter((r) => r.split !== "test")
        .map((r) => (r.counts ? (r.counts[name] ?? 0) : null)),
    })),
  };
}
