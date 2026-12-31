import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { supabase } from "./supabase";
import type { Crew, Idea, Person, Profile, Show, Suggestion, Task, TaskTemplate, VideoRequest } from "./types";

interface DataState {
  shows: Show[];
  tasks: Task[];
  people: Profile[];
  crew: Crew[];
  templates: TaskTemplate[];
  requests: VideoRequest[];
  /** Omar's ideas shelf (empty for everyone else). */
  ideas: Idea[];
  /** Suggestions: all of them for Omar and Shahenda, your own for Galal and Hossieny. */
  suggestions: Suggestion[];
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
  templates: [],
  requests: [],
  ideas: [],
  suggestions: [],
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
  const [templates, setTemplates] = useState<TaskTemplate[]>([]);
  const [requests, setRequests] = useState<VideoRequest[]>([]);
  const [ideas, setIdeas] = useState<Idea[]>([]);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  const reload = useCallback(async () => {
    const mySeq = ++seq.current;
    const [s, t, p, c, tp, rq, id, sg] = await Promise.all([
      supabase.from("shows").select("*").order("created_at"),
      supabase
        .from("tasks")
        .select(
          "*, checklist_items(id, task_id, text, done, position, stage, assignee_profile_id, assignee_crew_id, due_date, days_before_due, needs_approval, approval, approval_note, note, step_people(id, profile_id, crew_id)), task_links(id, task_id, url, title, position), task_assignees(profile_id), task_crew(crew_id), task_images(id, task_id, stage, item_id, path, name, width, height, created_at), task_files(id, task_id, item_id, stage, path, name, size, mime, created_at), stage_people(id, task_id, stage, profile_id, crew_id)",
        )
        .order("created_at"),
      supabase.from("profiles").select("*").order("created_at"),
      supabase.from("crew").select("*").order("name"),
      supabase.from("task_templates").select("*, template_steps(*)").order("position").order("created_at"),
      supabase.from("video_requests").select("*").order("created_at"),
      supabase.from("ideas").select("id, text, created_at").order("created_at", { ascending: false }),
      supabase.from("suggestions").select("*").order("created_at", { ascending: false }),
    ]);
    if (mySeq !== seq.current) return; // a newer reload already finished
    if (s.error || t.error || p.error || c.error || tp.error || rq.error || id.error) {
      setError((s.error ?? t.error ?? p.error ?? c.error ?? tp.error ?? rq.error ?? id.error)!.message);
    } else {
      setError(null);
      setShows(s.data as Show[]);
      setPeople(p.data as Profile[]);
      setCrew(c.data as Crew[]);
      setRequests(rq.data as VideoRequest[]);
      setIdeas(id.data as Idea[]);
      // Suggestions are new: if the table isn't there yet, the rest of the app still works.
      setSuggestions(sg.error ? [] : (sg.data as Suggestion[]));
      setTemplates((tp.data as TaskTemplate[]).map((x) => ({ ...x, template_steps: [...x.template_steps].sort((a, b) => a.position - b.position) })));
      setTasks(
        (t.data as Task[]).map((task) => ({
          ...task,
          checklist_items: [...task.checklist_items].sort((a, b) => a.position - b.position),
          task_links: [...task.task_links].sort((a, b) => a.position - b.position),
          task_images: [...(task.task_images ?? [])].sort((a, b) => a.created_at.localeCompare(b.created_at)),
          stage_people: task.stage_people ?? [],
          task_files: [...(task.task_files ?? [])].sort((a, b) => a.created_at.localeCompare(b.created_at)),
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
      .on("postgres_changes", { event: "*", schema: "public", table: "task_images" }, schedule)
      .on("postgres_changes", { event: "*", schema: "public", table: "task_files" }, schedule)
      .on("postgres_changes", { event: "*", schema: "public", table: "stage_people" }, schedule)
      .on("postgres_changes", { event: "*", schema: "public", table: "step_people" }, schedule)
      .on("postgres_changes", { event: "*", schema: "public", table: "task_templates" }, schedule)
      .on("postgres_changes", { event: "*", schema: "public", table: "template_steps" }, schedule)
      .on("postgres_changes", { event: "*", schema: "public", table: "video_requests" }, schedule)
      .on("postgres_changes", { event: "*", schema: "public", table: "suggestions" }, schedule)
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
      ...crew.filter((c) => !c.hiring).map((c) => ({ id: c.id, name: c.name, crew: true })),
    ],
    [people, crew],
  );

  return (
    <DataContext.Provider value={{ shows, tasks, people, crew, templates, requests, ideas, suggestions, everyone, loading, error, reload, patchTask }}>
      {children}
    </DataContext.Provider>
  );
}

export const useData = () => useContext(DataContext);
