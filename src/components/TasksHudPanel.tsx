import { useState } from 'react';
import { Check, CheckSquare, Plus, X } from 'lucide-react';
import type { JarvisTask, ReactorTheme } from '../types';
import { HudPanel } from './HudPanel';

interface TasksHudPanelProps {
  theme: ReactorTheme;
  tasks: JarvisTask[];
  onAddTask: (text: string) => void;
  onToggleTask: (id: string) => void;
  onDeleteTask: (id: string) => void;
  onClearDone: () => void;
  className?: string;
}

export function TasksHudPanel({
  theme,
  tasks,
  onAddTask,
  onToggleTask,
  onDeleteTask,
  onClearDone,
  className = '',
}: TasksHudPanelProps) {
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = draft.trim();
    if (!clean) return;
    onAddTask(clean);
    setDraft('');
    setAdding(false);
  };

  const doneCount = tasks.filter((t) => t.done).length;

  const footer = adding ? (
    <form onSubmit={handleSubmit} className="flex items-center gap-1.5">
      <input
        type="text"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder="New task or reminder…"
        autoFocus
        maxLength={140}
        className="flex-1 min-w-0 bg-black/75 border border-red-500/40 rounded px-2 py-1 text-xs text-white placeholder:text-[#74676b] focus:outline-none focus:border-red-400"
      />
      <button
        type="submit"
        disabled={!draft.trim()}
        className="px-2.5 py-1 text-[11px] font-semibold bg-red-600 hover:bg-red-500 disabled:opacity-40 text-white rounded cursor-pointer shrink-0"
      >
        Add
      </button>
      <button
        type="button"
        onClick={() => {
          setAdding(false);
          setDraft('');
        }}
        aria-label="Cancel adding task"
        className="p-1 text-[#9b8d91] hover:text-white cursor-pointer shrink-0"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </form>
  ) : (
    <div className="flex items-center justify-center gap-3">
      <button
        type="button"
        onClick={() => setAdding(true)}
        className="inline-flex items-center gap-1 text-xs font-medium text-[#ff4c58] hover:text-red-200 transition-colors cursor-pointer whitespace-nowrap"
      >
        Add New Task
        <Plus className="w-3.5 h-3.5" />
      </button>
      {doneCount > 0 && (
        <>
          <span className="text-red-500/35 text-xs">•</span>
          <button
            type="button"
            onClick={onClearDone}
            className="text-[11px] text-[#8f8185] hover:text-white cursor-pointer whitespace-nowrap"
          >
            Clear done ({doneCount})
          </button>
        </>
      )}
    </div>
  );

  return (
    <HudPanel
      title="My Tasks"
      icon={<CheckSquare className="w-4 h-4" />}
      theme={theme}
      footer={footer}
      className={className}
    >
      <div className="flex-1 min-h-0 overflow-y-auto jarvis-scroll px-4 py-1.5">
        {tasks.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center py-5 space-y-1">
            <p className="text-xs text-[#9b8d91]">No tasks queued yet</p>
            <p className="text-[11px] text-[#6d6064]">
              Click below or say “Add a task to…”
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-red-500/15">
            {tasks.map((task) => (
              <li key={task.id} className="group py-2 flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => onToggleTask(task.id)}
                  aria-label={task.done ? `Mark "${task.text}" incomplete` : `Complete "${task.text}"`}
                  className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 transition-all cursor-pointer ${
                    task.done
                      ? 'bg-[#e11d2e] text-white shadow-[0_0_8px_rgba(255,34,48,0.6)]'
                      : 'border border-[#9b8d91]/60 hover:border-red-400'
                  }`}
                >
                  {task.done && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                </button>
                <button
                  type="button"
                  onClick={() => onToggleTask(task.id)}
                  className={`flex-1 min-w-0 text-left text-xs leading-snug truncate cursor-pointer transition-colors ${
                    task.done
                      ? 'line-through text-[#8c7f83]'
                      : 'text-[#f2ebed] hover:text-white'
                  }`}
                  title={task.text}
                >
                  {task.text}
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteTask(task.id)}
                  aria-label={`Delete task ${task.text}`}
                  className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-0.5 text-[#7e7074] hover:text-red-400 transition-opacity cursor-pointer shrink-0"
                >
                  <X className="w-3 h-3" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </HudPanel>
  );
}
