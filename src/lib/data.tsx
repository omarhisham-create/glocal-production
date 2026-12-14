import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { supabase } from "./supabase";
import type { Show, Task } from "./types";

interface DataState {
  shows: Show[];
  tasks: Task[];
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
  /** Apply a change locally right away (optimistic), before the server confirms. */
  patchTask: (id: string, fn: (t: Task) => Task) => void;
}

const DataContext = createContext<DataState>({
  shows: [],
  tasks: [],
  loading: true,
  error: null,
  reload: async () => {},
  patchTask: () => {},
});

export function DataProvider({ children }: { children: ReactNode }) {
  const [shows, setShows] = useState<Show[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  const reload = useCallback(async () => {
    const mySeq = ++seq.current;
    const [s, t] = await Promise.all([
      supabase.from("shows").select("*").order("created_at"),
      supabase
        .from("tasks")
        .select("*, checklist_items(id, task_id, text, done, position)")
        .order("created_at"),
    ]);
    if (mySeq !== seq.current) return; // a newer reload already finished
    if (s.error || t.error) {
      setError((s.error ?? t.error)!.message);
    } else {
      setError(null);
      setShows(s.data as Show[]);
      setTasks(
        (t.data as Task[]).map((task) => ({
          ...task,
          checklist_items: [...task.checklist_items].sort((a, b) => a.position - b.position),
        })),
      );
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    reload();
    // Live updates: when anyone on the team changes something, refresh.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(reload, 250);
    };
    const channel = supabase
      .channel("planner")
      .on("postgres_changes", { event: "*", schema: "public", table: "tasks" }, schedule)
      .on("postgres_changes", { event: "*", schema: "public", table: "shows" }, schedule)
      .on("postgres_changes", { event: "*", schema: "public", table: "checklist_items" }, schedule)
      .subscribe();
    const onFocus = () => reload();
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onFocus);
    return () => {
      clearTimeout(timer);
      supabase.removeChannel(channel);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onFocus);
    };
  }, [reload]);

  const patchTask = useCallback((id: string, fn: (t: Task) => Task) => {
    setTasks((prev) => prev.map((t) => (t.id === id ? fn(t) : t)));
  }, []);

  return (
    <DataContext.Provider value={{ shows, tasks, loading, error, reload, patchTask }}>
      {children}
    </DataContext.Provider>
  );
}

export const useData = () => useContext(DataContext);
