import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { supabase } from "./supabase";
import type { Crew, Person, Profile, Show, Task } from "./types";

interface DataState {
  shows: Show[];
  tasks: Task[];
  people: Profile[];
  crew: Crew[];
  /** Team members first, then crew, for "Who's on it". */
  everyone: Person[];
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
  /** Apply a change locally right away (optimistic), before the server confirms. */
  patchTask: (id: string, fn: (t: Task) => Task) => void;
}

const DataContext = createContext<DataState>({
  shows: [],
  tasks: [],
  people: [],
  crew: [],
  everyone: [],
  loading: true,
  error: null,
  reload: async () => {},
  patchTask: () => {},
});

export function DataProvider({ children }: { children: ReactNode }) {
  const [shows, setShows] = useState<Show[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [people, setPeople] = useState<Profile[]>([]);
  const [crew, setCrew] = useState<Crew[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  const reload = useCallback(async () => {
    const mySeq = ++seq.current;
    const [s, t, p, c] = await Promise.all([
      supabase.from("shows").select("*").order("created_at"),
      supabase
        .from("tasks")
        .select(
          "*, checklist_items(id, task_id, text, done, position, stage, assignee_profile_id, assignee_crew_id, due_date), task_links(id, task_id, url, title, position), task_assignees(profile_id), task_crew(crew_id)",
        )
        .order("created_at"),
      supabase.from("profiles").select("*").order("created_at"),
      supabase.from("crew").select("*").order("name"),
    ]);
    if (mySeq !== seq.current) return; // a newer reload already finished
    if (s.error || t.error || p.error || c.error) {
      setError((s.error ?? t.error ?? p.error ?? c.error)!.message);
    } else {
      setError(null);
      setShows(s.data as Show[]);
      setPeople(p.data as Profile[]);
      setCrew(c.data as Crew[]);
      setTasks(
        (t.data as Task[]).map((task) => ({
          ...task,
          checklist_items: [...task.checklist_items].sort((a, b) => a.position - b.position),
          task_links: [...task.task_links].sort((a, b) => a.position - b.position),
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
      .on("postgres_changes", { event: "*", schema: "public", table: "task_links" }, schedule)
      .on("postgres_changes", { event: "*", schema: "public", table: "task_assignees" }, schedule)
      .on("postgres_changes", { event: "*", schema: "public", table: "profiles" }, schedule)
      .on("postgres_changes", { event: "*", schema: "public", table: "crew" }, schedule)
      .on("postgres_changes", { event: "*", schema: "public", table: "task_crew" }, schedule)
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

  const everyone = useMemo<Person[]>(
    () => [
      ...people.map((p) => ({ id: p.id, name: p.full_name || p.email.split("@")[0], crew: false })),
      ...crew.map((c) => ({ id: c.id, name: c.name, crew: true })),
    ],
    [people, crew],
  );

  return (
    <DataContext.Provider value={{ shows, tasks, people, crew, everyone, loading, error, reload, patchTask }}>
      {children}
    </DataContext.Provider>
  );
}

export const useData = () => useContext(DataContext);
