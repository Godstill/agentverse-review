import { useId } from "react";
import type { ReviewDiffEntry, ReviewDiffField, ReviewVersionDiff } from "../services/review-version-diff";

interface VersionPair {
  baseVersion: number;
  targetVersion: number;
}

interface Props extends VersionPair {
  diff: ReviewVersionDiff;
}

const CHANGE_BADGES = {
  added: { label: "新增", className: "bg-emerald-100 text-emerald-900" },
  removed: { label: "删除", className: "bg-rose-100 text-rose-900" },
  changed: { label: "修改", className: "bg-amber-100 text-amber-950" },
};

function VersionValue({ version, value, base }: { version: number; value: string | null; base: boolean }) {
  const missing = value === null || value === "";
  const content = value === null ? "此版本中不存在" : value || "未填写";

  return (
    <div className={"min-w-0 flex-[1_1_12rem] rounded-lg border p-3 " + (base
      ? "border-rose-200 bg-rose-50/70"
      : "border-emerald-200 bg-emerald-50/70")}>
      <p className="mb-1 font-mono text-xs font-semibold text-slate-700">v{version}</p>
      <p className={"whitespace-pre-wrap text-sm leading-6 [overflow-wrap:anywhere] " + (missing
        ? "text-slate-500"
        : "text-slate-800")}>
        {content}
      </p>
    </div>
  );
}

function DiffValues({ field, baseVersion, targetVersion }: VersionPair & { field: ReviewDiffField }) {
  return (
    <div className="flex flex-wrap gap-2">
      <VersionValue version={baseVersion} value={field.before} base />
      <VersionValue version={targetVersion} value={field.after} base={false} />
    </div>
  );
}

function DiffGroup({ title, entries, baseVersion, targetVersion }: VersionPair & {
  title: string;
  entries: ReviewDiffEntry[];
}) {
  if (!entries.length) return null;

  return (
    <section className="space-y-3">
      <h4 className="text-sm font-semibold text-slate-900">{title}</h4>
      {entries.map((entry) => {
        const badge = CHANGE_BADGES[entry.kind];
        return (
          <article key={entry.id} className="space-y-3 rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <h5 className="min-w-0 text-sm font-semibold text-slate-900 [overflow-wrap:anywhere]">
                <span className="mr-2 font-mono text-xs text-emerald-800">{entry.id}</span>{entry.title}
              </h5>
              <span className={"rounded px-1.5 py-0.5 text-xs font-medium " + badge.className}>{badge.label}</span>
            </div>
            <dl className="space-y-3">
              {entry.fields.map((field) => (
                <div key={field.label}>
                  <dt className="mb-1.5 text-xs font-medium text-slate-700">{field.label}</dt>
                  <dd><DiffValues field={field} baseVersion={baseVersion} targetVersion={targetVersion} /></dd>
                </div>
              ))}
            </dl>
          </article>
        );
      })}
    </section>
  );
}

export function ReviewVersionComparison({ diff, baseVersion, targetVersion }: Props) {
  const headingId = useId();
  const hasChanges = Boolean(diff.summary || diff.requirements.length || diff.questions.length);

  return (
    <section aria-labelledby={headingId} className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id={headingId} className="text-sm font-semibold text-slate-900">版本差异</h3>
        <p className="font-mono text-xs text-slate-600">v{baseVersion} → v{targetVersion}</p>
      </div>
      {!hasChanges && <p className="text-sm text-slate-600">两个版本的用户目标、需求条目和澄清问题相同。</p>}
      {diff.summary && (
        <section className="space-y-2">
          <h4 className="text-sm font-semibold text-slate-900">{diff.summary.label}</h4>
          <DiffValues field={diff.summary} baseVersion={baseVersion} targetVersion={targetVersion} />
        </section>
      )}
      <DiffGroup title="需求条目" entries={diff.requirements} baseVersion={baseVersion} targetVersion={targetVersion} />
      <DiffGroup title="澄清问题" entries={diff.questions} baseVersion={baseVersion} targetVersion={targetVersion} />
    </section>
  );
}
