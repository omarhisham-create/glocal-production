export type Role = "admin" | "editor" | "viewer";
export type Brand = "glocal" | "glocal_sports" | "glocal_plus" | "general";
export type ShowFormat = "short" | "long";
export type ShowStatus = "idea" | "in_development" | "in_production" | "on_air" | "paused";
export type TaskStatus = "todo" | "in_progress" | "done";
export type Lang = "en" | "ar";
export type Stage = "pre" | "production" | "post" | "published";
export type Priority = "now" | "soon" | "later";
export type TaskKind = "production" | "simple";
/** What someone can do: admin (Omar), edit the plan (Shahenda), approve (Galal), view and suggest (Hossieny), platform manager. */
export type Access = "admin" | "edit" | "approve" | "suggest" | "head";
export type Platform = Exclude<Brand, "general">;
export type Approval = "waiting" | "yes" | "change";
export type RequestStatus = "waiting" | "accepted" | "not_now";

export interface Profile {
  id: string;
  email: string;
  full_name: string | null;
  role: Role;
  language: Lang;
  title: string | null;
  access: Access;
  /** Platform managers only see this platform. */
  platform: Platform | null;
  created_at: string;
}

export interface TaskImage {
  id: string;
  task_id: string;
  stage: Stage | null;
  item_id: string | null;
  path: string;
  name: string | null;
  width: number | null;
  height: number | null;
  created_at: string;
}

export interface TemplateStep {
  id: string;
  template_id: string;
  stage: Exclude<Stage, "published">;
  text: string;
  days_before_due: number | null;
  position: number;
}

export interface TaskTemplate {
  id: string;
  name: string;
  format: ShowFormat | null;
  position: number;
  template_steps: TemplateStep[];
}

/** Someone on tasks who has no account (crew, host, freelancer). */
export interface Crew {
  id: string;
  name: string;
  title: string | null;
  /** An open role, not hired yet. */
  hiring: boolean;
  created_at: string;
}

export interface VideoRequest {
  id: string;
  brand: Platform;
  title: string;
  format: ShowFormat;
  show_id: string | null;
  shoot_date: string | null;
  publish_date: string | null;
  notes: string;
  script_path: string | null;
  questions_path: string | null;
  requested_by: string;
  status: RequestStatus;
  back_on: string | null;
  decided_by: string | null;
  decided_at: string | null;
  task_id: string | null;
  created_at: string;
}

export interface Idea {
  id: string;
  text: string;
  created_at: string;
}

/** Anyone who can be on a task: a team member or crew. */
export interface Person {
  id: string;
  name: string;
  crew: boolean;
}

export interface Show {
  id: string;
  name: string;
  brand: Brand;
  format: ShowFormat;
  status: ShowStatus;
  description: string | null;
  /** Ongoing (episodes, set up once) or a one-time project. */
  ongoing: boolean;
  /** A limited series (ongoing = true too): set up once, a known number of episodes, then it ends. */
  limited: boolean;
  planned_episodes: number | null;
  created_at: string;
  updated_at: string;
}

export interface ChecklistItem {
  id: string;
  task_id: string;
  text: string;
  done: boolean;
  position: number;
  stage: Stage | null;
  assignee_profile_id: string | null;
  assignee_crew_id: string | null;
  due_date: string | null;
  /** Set on steps made from a template: the date follows the task's due date. */
  days_before_due: number | null;
  /** Needs the approving manager's OK (Galal) once it's ticked. */
  needs_approval: boolean;
  approval: Approval | null;
  approval_note: string | null;
  /** Details for this step: what, where, how. */
  note: string;
  /** Everyone on this step (one or more). */
  step_people: { id: string; profile_id: string | null; crew_id: string | null }[];
}

export interface TaskFile {
  id: string;
  task_id: string;
  item_id: string | null;
  stage: Stage | null;
  path: string;
  name: string;
  size: number | null;
  mime: string | null;
  created_at: string;
}

export interface TaskLink {
  id: string;
  task_id: string;
  url: string;
  title: string | null;
  position: number;
}

export interface Task {
  id: string;
  title: string;
  brand: Brand;
  show_id: string | null;
  status: TaskStatus;
  kind: TaskKind;
  stage: Stage;
  priority: Priority;
  due_date: string | null;
  pre_due: string | null;
  production_due: string | null;
  post_due: string | null;
  notes: string;
  /** The hidden task that holds an ongoing program's setup steps. */
  is_setup: boolean;
  created_at: string;
  updated_at: string;
  checklist_items: ChecklistItem[];
  task_links: TaskLink[];
  task_assignees: { profile_id: string }[];
  task_crew: { crew_id: string }[];
  task_images: TaskImage[];
  task_files: TaskFile[];
  stage_people: StagePerson[];
}

/** Who is on Shooting or Post-production for a video (those stages have no steps). */
export interface StagePerson {
  id: string;
  task_id: string;
  stage: "production" | "post";
  profile_id: string | null;
  crew_id: string | null;
}

export const BRANDS: Brand[] = ["glocal", "glocal_sports", "glocal_plus", "general"];
export const TASK_STATUSES: TaskStatus[] = ["todo", "in_progress", "done"];
export const SHOW_STATUSES: ShowStatus[] = ["idea", "in_development", "in_production", "on_air", "paused"];
export const SHOW_FORMATS: ShowFormat[] = ["short", "long"];
export const STAGES: Stage[] = ["pre", "production", "post", "published"];
export const WORK_STAGES: Exclude<Stage, "published">[] = ["pre", "production", "post"];
export const PRIORITIES: Priority[] = ["now", "soon", "later"];
export const ROLES: Role[] = ["admin", "editor", "viewer"];
export const PLATFORMS: Platform[] = ["glocal", "glocal_sports", "glocal_plus"];
export const ACCESSES: Access[] = ["admin", "edit", "approve", "suggest", "head"];

/** Galal's or Hossieny's suggestion; Omar or Shahenda accepts it (it's applied) or says no thanks. */
export type SuggestionKind = "note" | "add_step" | "step_people" | "step_date";
export interface Suggestion {
  id: string;
  kind: SuggestionKind;
  task_id: string | null;
  show_id: string | null;
  item_id: string | null;
  body: string | null;
  profile_ids: string[];
  crew_ids: string[];
  due_date: string | null;
  by: string;
  status: "waiting" | "accepted" | "declined";
  reply: string | null;
  decided_by: string | null;
  decided_at: string | null;
  created_at: string;
}
