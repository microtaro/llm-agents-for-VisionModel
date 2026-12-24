import {
  createContext,
  useContext,
  useLayoutEffect,
  type Dispatch,
  type SetStateAction,
} from "react";
import type { LookingAt } from "./talk";
type Focus = LookingAt["focus"];
export const SetScreenFocus = createContext<Dispatch<SetStateAction<Focus>> | null>(null);

export function useScreenFocus(focus: Focus) {
  const set = useContext(SetScreenFocus);
  const { kind, reference, title, trial } = focus ?? {};
  useLayoutEffect(() => {
    if (!set || !kind || !title || !reference) return;
    const item = { kind, reference: reference.slice(0, 400), title: title.slice(0, 400), trial };
    set(item);
    return () => set((old) => (old === item ? undefined : old));
  }, [set, kind, title, reference, trial]);
}
