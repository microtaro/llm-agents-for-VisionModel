// What a person chose while looking, kept for the tab and shared by the screens that show it
// (annotation's lib/viewState.ts: a state shown in two places changes from either side). Without
// storage it lasts while the page is open.
import { useEffect, useSyncExternalStore } from "react";
import type { AgentKey } from "@/api/types";
import type { LookingAt } from "./talk";
import { placeOfWorker, workerAt } from "./home";

const memory = new Map<string, string>();
const listeners = new Set<() => void>();

function readStored(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return memory.get(key) ?? null;
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) window.sessionStorage.removeItem(key);
    else window.sessionStorage.setItem(key, value);
  } catch {
    if (value === null) memory.delete(key);
    else memory.set(key, value);
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function useStored(key: string): [string | null, (value: string | null) => void] {
  const value = useSyncExternalStore(
    subscribe,
    () => readStored(key),
    () => null,
  );
  return [value, (next) => write(key, next)];
}

/** Stays with its proposal while a person opens its evidence or answers by typing 2. */
export function useDeclineDraft(id: string) {
  return useStored(`modelloop.decline.${id}`);
}

export function declineDraft(id: string): string {
  return readStored(`modelloop.decline.${id}`)?.trim() ?? "";
}

export function useProposalDraft(id: string) {
  return useStored(`modelloop.edit.${id}`);
}

export function proposalDraft(id: string) {
  return readStored(`modelloop.edit.${id}`);
}

export function clearProposalDraft(id: string) {
  write(`modelloop.decline.${id}`, null);
  write(`modelloop.edit.${id}`, null);
}

// Kept in this browser beyond the tab (a person's own arrangement of the screen).
function readLocal(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return memory.get(`local:${key}`) ?? null;
  }
}

function writeLocal(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    if (value === null) memory.delete(`local:${key}`);
    else memory.set(`local:${key}`, value);
  }
  for (const listener of listeners) listener();
}

function useLocal(key: string): [string | null, (value: string | null) => void] {
  const value = useSyncExternalStore(subscribe, () => readLocal(key));
  return [value, (next) => writeLocal(key, next)];
}

/** The library's finding words and order, kept for the tab. */
export function useLibraryFind(): [
  { query: string; order: string; task?: string },
  (next: { query: string; order: string; task?: string }) => void,
] {
  const [value, set] = useStored("modelloop.library-find");
  const found = value
    ? (JSON.parse(value) as { query: string; order: string; task?: string })
    : { query: "", order: "new" };
  return [found, (next) => set(JSON.stringify(next))];
}

export function useDatasetSearch() {
  return useStored("modelloop.dataset-search");
}

/** Return from a model to the same set and the same filters. */
export function useModelFind(section: string, task?: string) {
  const [value, set] = useStored("modelloop.models." + section + "." + (task ?? ""));
  const found: { query: string; state: string } = value
    ? JSON.parse(value)
    : { query: "", state: "" };
  return [found, (next: typeof found) => set(JSON.stringify(next))] as const;
}

/** A place's key for what is kept per place: an experiment's id, or the library. */
export function placeKey(experimentId: string | null): string {
  return experimentId ?? "library";
}

/** The newest line seen of each worker's talk, per place (the "new" mark). */
export function useSeenLines(
  place: string,
): [Partial<Record<AgentKey, number>>, (agent: AgentKey, id: number) => void] {
  const [value, set] = useLocal(`modelloop.seen.${place}`);
  const seen = value ? (JSON.parse(value) as Partial<Record<AgentKey, number>>) : {};
  return [seen, (agent, id) => set(JSON.stringify({ ...seen, [agent]: id }))];
}

/** The left panel's arrangement: its width, on the right instead, folded to the buttons. */
export interface SideLayout {
  width: number;
  right: boolean;
  folded: boolean;
}

const narrowScreen =
  typeof window !== "undefined" ? window.matchMedia?.("(max-width: 999px)") : undefined;
function watchWidth(notify: () => void) {
  narrowScreen?.addEventListener("change", notify);
  return () => narrowScreen?.removeEventListener("change", notify);
}
function isNarrow() {
  return narrowScreen?.matches ?? false;
}
function layoutKey(narrow: boolean) {
  return narrow ? "modelloop.side-layout.narrow" : "modelloop.side-layout";
}
/** In one column the conversation sits above the material. Only fold it
 * when the person explicitly opens a reference in the conversation. */
export function readOnRight() {
  if (!isNarrow()) return;
  const key = layoutKey(true);
  const layout = JSON.parse(readLocal(key) ?? "{}") as Partial<SideLayout>;
  if (layout.folded === false) {
    writeLocal(key, JSON.stringify({ ...layout, folded: true }));
    window.scrollTo(0, 0);
  }
}
function revealTalk() {
  const narrow = isNarrow(),
    key = layoutKey(narrow);
  const layout = JSON.parse(readLocal(key) ?? "{}") as Partial<SideLayout>;
  if (layout.folded ?? narrow) writeLocal(key, JSON.stringify({ ...layout, folded: false }));
}

export function useSideLayout(): [SideLayout, (next: Partial<SideLayout>) => void] {
  const narrow = useSyncExternalStore(watchWidth, isNarrow, () => false);
  const [value, set] = useLocal(layoutKey(narrow));
  const now: SideLayout = {
    width: 360,
    right: false,
    folded: narrow,
    ...(value ? (JSON.parse(value) as Partial<SideLayout>) : {}),
  };
  return [now, (next) => set(JSON.stringify({ ...now, ...next }))];
}

/** Where a box is answered: its worker's talk at the worker's place (the library's worker's box
 * is in the library's talk). */
export function talkPlaceOfBox(box: { agent: AgentKey; experiment_id: string | null }): string {
  return placeKey(placeOfWorker(box.agent) === "library" ? null : box.experiment_id);
}

/** Go to where a proposal is answered: its worker's talk, its chat, its line. */
export function toLineOfBox(box: {
  id: string;
  agent: AgentKey;
  experiment_id: string | null;
  chat_id?: number | null;
}) {
  const place = talkPlaceOfBox(box);
  revealTalk();
  if (box.chat_id) {
    const key = `modelloop.chat.${place}`;
    const chats = JSON.parse(readStored(key) ?? "{}") as Record<string, number | null>;
    write(key, JSON.stringify({ ...chats, [box.agent]: box.chat_id }));
  }
  write(`modelloop.line.${place}`, `box:${box.id}`);
}

/** A line of the talk to open at, once. */
export function useLineToShow(place: string): [string | null, (id: string | null) => void] {
  return useStored(`modelloop.line.${place}`);
}

/** Coming in to an experiment to talk with its worker: at one chat and one line, else at its
 * latest chat (a request the reception handed over is in a new one). */
export function enterToTalk(experimentId: string | null, chat?: number, line?: number) {
  const place = placeKey(experimentId);
  if (line !== undefined || chat != null) revealTalk();
  if (line !== undefined) write(`modelloop.line.${place}`, String(line));
  const key = `modelloop.chat.${place}`;
  const chats = storedChats(readStored(key));
  const worker = workerAt(experimentId ? "experiment" : "library");
  const { [worker]: _, ...others } = chats;
  write(key, JSON.stringify(chat === undefined ? others : { ...others, [worker]: chat }));
}

/** The experiment opened last: its steward can be chosen at the library. */
export function useLastExperiment(): [string | null, (id: string | null) => void] {
  return useLocal("modelloop.lastExperiment");
}

/** Remember an experiment as the one opened last. */
export function useRememberExperiment(experimentId: string) {
  useEffect(() => writeLocal("modelloop.lastExperiment", experimentId), [experimentId]);
}

function storedChats(value: string | null): Partial<Record<AgentKey, number>> {
  return value ? JSON.parse(value) : {};
}

export function decisionChat(experimentId: string) {
  return storedChats(readStored(`modelloop.chat.${placeKey(experimentId)}`))[
    workerAt("experiment")
  ];
}

/** The chat talked in with each worker of a place (none: the worker's latest). */
export function useChatOf(
  place: string,
): [Partial<Record<AgentKey, number>>, (agent: AgentKey, chat: number | null) => void] {
  const [value, set] = useStored(`modelloop.chat.${place}`);
  const chats = storedChats(value);
  return [
    chats,
    (agent, chat) => {
      const next = { ...chats };
      if (chat === null) delete next[agent];
      else next[agent] = chat;
      set(JSON.stringify(next));
    },
  ];
}


export function useAskDrafts(
  place: string,
): [Partial<Record<AgentKey, string>>, (agent: AgentKey, text: string) => void] {
  const [value] = useStored(`modelloop.ask.${place}`);
  const drafts = value ? (JSON.parse(value) as Partial<Record<AgentKey, string>>) : {};
  return [drafts, (agent, text) => setAskDraft(place, agent, text)];
}

/** A number already in the field must not select a replacement question or proposal. */
export function useDraftLine(place: string, agent: AgentKey) {
  return useStored(`modelloop.askLine.${place}.${agent}`);
}

/** The thing the draft refers to. Changing which picture is open must not retarget it. */
export function useDraftSubject(
  place: string,
  agent: AgentKey,
): [LookingAt | null, (subject: LookingAt | null) => void] {
  const [raw, set] = useStored(`modelloop.askSubject.${place}.${agent}`);
  return [
    raw ? (JSON.parse(raw) as LookingAt) : null,
    (subject) => set(subject ? JSON.stringify(subject) : null),
  ];
}

// A send lasts only for the lifetime of the request. It follows this draft
// through screen changes, but never survives a page reload. Keep the field
// editable. An acknowledgement belongs to the words AND the subject sent.
const inFlight = new Set<string>();

export function useSendingDraft(place: string, agent: AgentKey) {
  return useSyncExternalStore(subscribe, () => inFlight.has(`${place}.${agent}`));
}

export async function sendAskDraft(place: string, agent: AgentKey, submit: () => Promise<unknown>) {
  const key = `${place}.${agent}`;
  if (inFlight.has(key)) return;
  const snapshot = () =>
    [
      JSON.parse(readStored(`modelloop.ask.${place}`) ?? "{}")[agent],
      readStored(`modelloop.askSubject.${key}`),
    ] as const;
  const [words, subject] = snapshot();
  inFlight.add(key);
  for (const listener of listeners) listener();
  try {
    await submit();
    const [now, looking] = snapshot();
    if (words === now && subject === looking) setAskDraft(place, agent, "");
  } finally {
    inFlight.delete(key);
    for (const listener of listeners) listener();
  }
}

export function setAskDraft(place: string, agent: AgentKey, text: string) {
  if (!text.trim()) {
    write(`modelloop.askSubject.${place}.${agent}`, null);
    write(`modelloop.askLine.${place}.${agent}`, null);
  }
  const key = `modelloop.ask.${place}`;
  const value = readStored(key);
  const drafts = value ? (JSON.parse(value) as Partial<Record<AgentKey, string>>) : {};
  if (text) drafts[agent] = text;
  else delete drafts[agent];
  write(key, Object.keys(drafts).length ? JSON.stringify(drafts) : null);
}
