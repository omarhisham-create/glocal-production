export type Role = "admin" | "editor" | "viewer";
export type Brand = "glocal" | "glocal_sports" | "glocal_plus" | "general";
export type ShowFormat = "short" | "long";
export type ShowStatus = "idea" | "in_development" | "in_production" | "on_air" | "paused";
export type TaskStatus = "todo" | "in_progress" | "done";
export type Lang = "en" | "ar";

export interface Profile {
  id: string;
  email: string;
  full_name: string | null;
  role: Role;
  language: Lang;
  created_at: string;
}

export interface Show {
  id: string;
  name: string;
  brand: Brand;
  format: ShowFormat;
  status: ShowStatus;
  description: string | null;
  created_at: string;
  updated_at: string;
}

export interface ChecklistItem {
  id: string;
  task_id: string;
  text: string;
  done: boolean;
  position: number;
}

export interface Task {
  id: string;
  title: string;
  brand: Brand;
  show_id: string | null;
  status: TaskStatus;
  created_at: string;
  updated_at: string;
  checklist_items: ChecklistItem[];
}

export const BRANDS: Brand[] = ["glocal", "glocal_sports", "glocal_plus", "general"];
export const TASK_STATUSES: TaskStatus[] = ["todo", "in_progress", "done"];
export const SHOW_STATUSES: ShowStatus[] = ["idea", "in_development", "in_production", "on_air", "paused"];
export const SHOW_FORMATS: ShowFormat[] = ["short", "long"];
export const ROLES: Role[] = ["admin", "editor", "viewer"];
