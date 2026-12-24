import { Retry } from "@/components/Retry";
import { useState } from "react";
import { BookOpen, ChevronLeft, ChevronRight, ExternalLink, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/api/client";
import type { ObjectSet, Paper, Shown, Thought } from "@/api/types";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { errorText } from "@/lib/errorText";
import { go, whereQuery } from "@/lib/route";
import { documentBody, passage, openPapers } from "@/lib/papers";
import recommendedPapers from "@/lib/recommendedPapers.json";
import { queryClient, useApi } from "@/lib/useApi";

type Where = Shown["where"];
type Navigate = (where: Where) => void;
const input = "min-w-0 rounded border border-line bg-surface px-2 py-1.5 text-body";
function position(p: Pick<Paper, "page" | "part">) {
  return [p.page && t("paper.page", { n: p.page }), t("paper.part", { n: p.part })]
    .filter(Boolean)
    .join(" · ");
}

export function PaperReferences({
  thought,
  experimentId,
}: {
  thought: Thought;
  experimentId?: string;
}) {
  const refs = thought.references;
  if (!refs?.length) return null;
  const groups = new Map<string, typeof refs>();
  for (const r of refs) groups.set(r.paper_id, [...(groups.get(r.paper_id) ?? []), r]);
  return (
    <div className="my-1 grid gap-1 text-small">
      {[...groups].map(([id, items]) => (
        <details key={id} className="min-w-0 rounded border border-line bg-sheet px-2 py-1.5">
          <summary className="cursor-pointer text-action">
            <BookOpen className="mr-1 inline size-4" aria-hidden />
            <b>{items[0].title}</b> ·{" "}
            {[
              ...new Set(items.map((r) => (r.page ? t("paper.page", { n: r.page }) : position(r)))),
            ].join(" · ")}
          </summary>
          {items.map((r) => (
            <div
              data-reference={r.call}
              key={r.call}
              className="mt-2 border-l-2 border-action pl-2"
            >
              <div className="flex flex-wrap items-center gap-x-3">
                <Button
                  variant="link"
                  disabled={!experimentId}
                  onClick={() => experimentId && openPapers(experimentId, passage(r))}
                >
                  {position(r)}
                </Button>
                {experimentId && (
                  <Button
                    variant="link"
                    onClick={() =>
                      go({
                        screen: "objects",
                        experimentId,
                        id: null,
                        type: "agent_call",
                        where: { call: r.call },
                        title: t("paper.record", { n: r.call }),
                      })
                    }
                  >
                    {t("paper.record", { n: r.call })}
                  </Button>
                )}
              </div>
              {r.reason}
            </div>
          ))}
        </details>
      ))}
    </div>
  );
}

function Register({ close, open }: { close: () => void; open: Navigate }) {
  const [busy, setBusy] = useState(false);
  return (
    <form
      data-register-paper=""
      className="grid gap-3 rounded border border-line bg-sheet p-4 text-small"
      onSubmit={async (e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        setBusy(true);
        try {
          const result = await api<{ created: boolean; paper: Paper }>("/v1/library/papers", {
            body: await documentBody(data),
          });
          void queryClient.invalidateQueries({
            predicate: (q) =>
              q.queryKey.some((k) => typeof k === "string" && k.split("?")[0] === "paper"),
          });
          toast.success(t(result.created ? "paper.added" : "paper.duplicate"));
          close();
          open(passage(result.paper));
        } catch (reason) {
          toast.error(errorText(reason));
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="flex flex-wrap gap-2">
        <select name="kind" aria-label={t("paper.kind")} className={input}>
          <option value="paper">{t("paper.paper")}</option>
          <option value="memo">{t("paper.memo")}</option>
        </select>
        <input
          name="title"
          required
          maxLength={240}
          placeholder={t("paper.title")}
          aria-label={t("paper.title")}
          className={input + " flex-1"}
        />
      </div>
      <input
        name="source"
        required
        maxLength={1000}
        placeholder={t("paper.source")}
        aria-label={t("paper.source")}
        className={input}
      />
      <input
        name="keywords"
        maxLength={500}
        placeholder={t("paper.keywords")}
        aria-label={t("paper.keywords")}
        className={input}
      />
      <label className="grid gap-1">
        {t("paper.file")}
        <input
          className="min-w-0 file:mr-2 file:cursor-pointer file:rounded file:border file:border-line file:bg-surface file:px-3 file:py-1"
          name="file"
          type="file"
          accept=".pdf,.md,.txt"
        />
      </label>
      <textarea
        name="body"
        maxLength={2000000}
        rows={4}
        placeholder={t("paper.paste")}
        aria-label={t("paper.paste")}
        className={input}
      />
      <span className="text-muted-foreground">{t("paper.limit")}</span>
      <div className="flex justify-end gap-3">
        <Button onClick={close} disabled={busy}>
          {t("paper.cancel")}
        </Button>
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? "…" : t("paper.save")}
        </Button>
      </div>
    </form>
  );
}

export function PaperText({ item: p }: { item: Paper }) {
  return (
    <article className="min-w-0 rounded border border-line bg-sheet p-4 [overflow-wrap:anywhere]">
      <b>{p.title}</b>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 text-small text-muted-foreground">
        {position(p)}
        {p.page && (
          <a
            className="rounded border border-line bg-surface px-2 py-1 text-action"
            href={`/v1/library/papers/${p.paper_id}/pdf#page=${p.page}`}
            target="_blank"
            rel="noreferrer"
          >
            {t("paper.pdf", { n: p.page })}
          </a>
        )}
        {/^https?:\/\//i.test(p.source) ? (
          <a className="text-action underline" href={p.source} target="_blank" rel="noreferrer">
            {p.source}
          </a>
        ) : (
          p.source
        )}
      </div>
      {p.skipped > 0 && <div className="text-failed">{t("paper.skipped", { n: p.skipped })}</div>}
      <p
        className={p.page ? "mb-0 leading-relaxed" : "mb-0 whitespace-pre-line leading-relaxed"}
        dir="auto"
      >
        {p.text ?? p.preview}
      </p>
    </article>
  );
}

function RecommendedPapers({ empty }: { empty: boolean }) {
  const papers = Object.entries(recommendedPapers);
  return (
    <details open={empty} className="min-w-0 rounded border border-line bg-sheet px-4">
      <summary className="cursor-pointer py-2.5 font-semibold text-action pointer-coarse:min-h-[44px]">
        {t("paper.recommended", { count: papers.length })}
      </summary>
      <p className="mt-0 mb-2 text-small text-muted-foreground">{t("paper.arxiv")}</p>
      <ul className="m-0 list-none divide-y divide-line p-0">
        {papers.map(([id, title]) => (
          <li key={id}>
            <a
              className="flex min-h-10 items-center justify-between gap-3 py-2 text-action underline-offset-2 hover:underline pointer-coarse:min-h-[44px]"
              href={`https://arxiv.org/abs/${id}`}
              target="_blank"
              rel="noreferrer"
            >
              {title}
              <ExternalLink className="size-4 shrink-0" aria-hidden />
            </a>
          </li>
        ))}
      </ul>
    </details>
  );
}

export function PaperPanel({
  items,
  where,
  open,
}: {
  items: Paper[];
  where: Where;
  open: Navigate;
}) {
  const [adding, setAdding] = useState(false);
  const first = items[0];
  const offset = Number(where.offset ?? 0);
  const overview = !where.q && !where.paper_id && !where.part && offset === 0;
  const within = where.paper_id ?? first?.paper_id;
  return (
    <section data-papers="" className="mx-auto grid w-full min-w-0 max-w-4xl gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="link"
          onClick={() => {
            setAdding(false);
            open({});
          }}
        >
          <BookOpen className="size-4" aria-hidden />
          {t("paper.all")}
        </Button>
        <form
          key={String(where.q ?? "") + String(where.part ?? "")}
          className="flex min-w-0 flex-1 basis-52 gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            const value = data.get("q");
            const q = typeof value === "string" ? value.trim() : "";
            open({
              ...(q ? { q } : {}),
              ...(within && q && data.has("within") ? { paper_id: within } : {}),
            });
          }}
        >
          <input
            name="q"
            type="search"
            className={input + " flex-1"}
            placeholder={t("paper.find")}
            aria-label={t("paper.find")}
            defaultValue={String(where.q ?? "")}
            maxLength={160}
          />
          {(where.paper_id || first?.text) && (
            <label className="flex items-center gap-1 text-small">
              <input name="within" type="checkbox" defaultChecked />
              {t("paper.within")}
            </label>
          )}
          <Button type="submit" aria-label={t("paper.search")}>
            <Search className="size-4" aria-hidden />
          </Button>
        </form>
        {!adding && (
          <Button onClick={() => setAdding(true)}>
            <Plus className="size-4" aria-hidden />
            {t("paper.add")}
          </Button>
        )}
      </div>
      {adding && <Register open={open} close={() => setAdding(false)} />}
      {overview && !adding && (
        <>
          {!first && <p className="m-0">{t("paper.empty")}</p>}
          <RecommendedPapers empty={!first} />
        </>
      )}
      {first?.text ? (
        <>
          <div className="flex items-center justify-center gap-3 text-small">
            <Button
              size="small"
              disabled={first.part === 1}
              aria-label={t("paper.prev")}
              onClick={() => open({ ...passage(first), part: first.part - 1 })}
            >
              <ChevronLeft className="size-4" />
            </Button>
            {first.part} / {first.parts}
            <Button
              size="small"
              disabled={first.part === first.parts}
              aria-label={t("paper.next")}
              onClick={() => open({ ...passage(first), part: first.part + 1 })}
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
          <PaperText item={first} />
        </>
      ) : !first ? (
        !overview && <span className="text-muted-foreground">{t("objects.none")}</span>
      ) : (
        <>
          <div className="flex items-center gap-2 text-small text-muted-foreground">
            {offset + 1}–{offset + items.length} / {first.total}
            {offset > 0 && (
              <Button
                size="small"
                onClick={() => open({ ...where, offset: Math.max(0, offset - 20) })}
              >
                {t("paper.prev")}
              </Button>
            )}
            {offset + items.length < first.total && (
              <Button
                size="small"
                onClick={() => open({ ...where, offset: offset + items.length })}
              >
                {t("paper.next")}
              </Button>
            )}
          </div>
          {items.map((p) => (
            <button
              type="button"
              className="grid min-w-0 cursor-pointer gap-1 rounded border border-line bg-sheet px-4 py-3 text-left [overflow-wrap:anywhere] hover:border-action"
              key={p.paper_id + p.part}
              onClick={() => open(passage(p))}
            >
              <div className="flex flex-wrap items-center gap-x-2 text-small text-muted-foreground">
                <span className="rounded bg-surface px-1">
                  {t(p.kind === "paper" ? "paper.paper" : "paper.memo")}
                </span>
                {p.keywords}
                <span className="ml-auto">{position(p)}</span>
              </div>
              <b className="text-action">{p.title}</b>
              {where.q && (
                <span className="line-clamp-2 text-small" dir="auto">
                  {p.preview}
                </span>
              )}
            </button>
          ))}
        </>
      )}
    </section>
  );
}

export function LibraryPapers({ where, open }: { where: Where; open: Navigate }) {
  const found = useApi<ObjectSet<Paper>>(
    "/v1/objects/paper?" + new URLSearchParams(whereQuery(where)),
  );
  if (found.error)
    return (
      <p className="text-failed">
        {errorText(found.error)} <Retry />
      </p>
    );
  if (!found.data || found.previous) return <span>…</span>;
  return <PaperPanel items={found.data.items} where={where} open={open} />;
}
