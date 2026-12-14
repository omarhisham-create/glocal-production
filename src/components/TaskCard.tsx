import { useDraggable } from "@dnd-kit/core";
import type { Show, Task, TaskStatus } from "../lib/types";
import { TASK_STATUSES } from "../lib/types";
import { BrandTag, Progress, statusDot } from "../lib/ui";
import { useI18n } from "../lib/i18n";

interface Props {
  task: Task;
  show?: Show;
  canEdit: boolean;
  showStatusMenu: boolean;
  draggable: boolean;
  onOpen: () => void;
  onStatus: (s: TaskStatus) => void;
  overlay?: boolean;
}

export function TaskCardBody({ task, show, canEdit, showStatusMenu, onStatus }: Omit<Props, "onOpen" | "draggable">) {
  const { t } = useI18n();
  const done = task.checklist_items.filter((i) => i.done).length;
  return (
    <>
      <div className="bidi text-[15px] font-medium leading-snug" dir="auto">
        {task.title}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <BrandTag brand={task.brand} />
        {show && (
          <span className="bidi max-w-full truncate text-xs text-gray-500 dark:text-gray-400" dir="auto">
            {show.name}
          </span>
        )}
        <span className="ms-auto">
          <Progress done={done} total={task.checklist_items.length} />
        </span>
      </div>
      {showStatusMenu && canEdit && (
        <label
          className="mt-2.5 flex items-center gap-2 border-t border-gray-100 pt-2 text-xs text-gray-500 dark:border-gray-800"
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <span className={`h-2 w-2 rounded-full ${statusDot[task.status]}`} />
          <span>{t("moveTo")}</span>
          <select
            className="ms-auto rounded-md border border-gray-200 bg-white px-2 py-1 text-xs font-medium text-gray-800 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100"
            value={task.status}
            onChange={(e) => onStatus(e.target.value as TaskStatus)}
            aria-label={t("status")}
            data-testid="card-status"
          >
            {TASK_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`status_${s}`)}
              </option>
            ))}
          </select>
        </label>
      )}
    </>
  );
}

export default function TaskCard(props: Props) {
  const { task, draggable, onOpen, canEdit } = props;
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: task.id,
    disabled: !draggable || !canEdit,
    data: { status: task.status },
  });
  return (
    <div
      ref={setNodeRef}
      {...(draggable && canEdit ? listeners : {})}
      {...(draggable && canEdit ? attributes : {})}
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === "Enter") onOpen();
      }}
      data-testid="task-card"
      data-task-title={task.title}
      className={`card cursor-pointer p-3 text-start shadow-sm transition hover:border-gray-300 hover:shadow dark:hover:border-gray-700 ${isDragging ? "opacity-40" : ""} ${draggable && canEdit ? "touch-manipulation" : ""}`}
    >
      <TaskCardBody {...props} />
    </div>
  );
}
