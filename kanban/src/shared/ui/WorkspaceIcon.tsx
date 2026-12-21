import {
    ArrowRight,
    ArrowUpDown,
    CalendarDays,
    ChartGantt,
    ChevronDown,
    Columns3,
    Download,
    Eye,
    Flag,
    Folder,
    IterationCw,
    Kanban,
    Keyboard,
    LayoutGrid,
    Lock,
    Play,
    Plus,
    Search,
    ShieldCheck,
    Table,
    type LucideIcon
} from 'lucide-react';

const ICONS = {
    lock: Lock,
    eye: Eye,
    arrowRight: ArrowRight,
    play: Play,
    finish: Flag,
    search: Search,
    keyboard: Keyboard,
    folder: Folder,
    board: Kanban,
    dashboard: LayoutGrid,
    table: Table,
    roadmap: ChartGantt,
    control: ShieldCheck,
    planner: CalendarDays,
    export: Download,
    chevronDown: ChevronDown,
    columns: Columns3,
    runner: IterationCw,
    plus: Plus,
    sort: ArrowUpDown
} satisfies Record<string, LucideIcon>;

export type WorkspaceIconName = keyof typeof ICONS;

export function WorkspaceIcon({ name }: { name: WorkspaceIconName }) {
    const Icon = ICONS[name];
    return <Icon className="workspace-icon" size={16} strokeWidth={1.75} aria-hidden="true" />;
}
