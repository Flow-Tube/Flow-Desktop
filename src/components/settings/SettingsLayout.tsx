import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  PlayCircle,
  LayoutGrid,
  Heart,
  Gauge,
  Wifi,
  Download,
  Database,
  Info,
  Palette,
  Music2,
  UsersRound,
  Keyboard,
  MicVocal,
  Bell,
  ShieldCheck,
  Hourglass,
  Languages,
} from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { getString } from '../../lib/i18n/index';
import { SETTINGS_CATEGORY_LABELS, SETTINGS_INDEX, type SettingEntry, type SettingsCategory } from '../../lib/settings/settingsIndex';
import { searchSettings } from '../../lib/settings/settingsSearch';
import { useDebounce } from '../../lib/useDebounce';
import { usePageEnterMotion } from '../../lib/usePageEnterMotion';
import { SETTINGS } from '../../lib/settings/schema';
import { useAppSettingsStore } from '../../store/useAppSettingsStore';
import { useNewSettingsStore } from '../../store/useNewSettingsStore';
import { useSettingsSearchStore } from '../../store/useSettingsSearchStore';
import { SettingsSearchResults } from './SettingsSearchResults';

export type { SettingsCategory };

const HIGHLIGHT_MS = 1600;

interface CategoryDef {
  id: SettingsCategory;
  icon: ReactNode;
}

const categories: CategoryDef[] = [
  { id: 'appearance', icon: <Palette size={18} /> },
  { id: 'profiles', icon: <UsersRound size={18} /> },
  { id: 'player', icon: <PlayCircle size={18} /> },
  { id: 'keyboard', icon: <Keyboard size={18} /> },
  { id: 'music', icon: <Music2 size={18} /> },
  { id: 'lyrics', icon: <MicVocal size={18} /> },
  { id: 'content', icon: <LayoutGrid size={18} /> },
  { id: 'subscriptions', icon: <Bell size={18} /> },
  { id: 'privacy', icon: <ShieldCheck size={18} /> },
  { id: 'wellbeing', icon: <Hourglass size={18} /> },
  { id: 'taste', icon: <Heart size={18} /> },
  { id: 'quality', icon: <Gauge size={18} /> },
  { id: 'network', icon: <Wifi size={18} /> },
  { id: 'language', icon: <Languages size={18} /> },
  { id: 'downloads', icon: <Download size={18} /> },
  { id: 'data', icon: <Database size={18} /> },
  { id: 'about', icon: <Info size={18} /> },
];

interface SettingsLayoutProps {
  children: (activeTab: SettingsCategory) => ReactNode;
}

export function SettingsLayout({ children }: SettingsLayoutProps) {
  // Other screens can open a section directly, such as the subscribe menu opening Content.
  const requested = (useLocation().state as { settingsCategory?: SettingsCategory } | null)?.settingsCategory;
  const [activeTab, setActiveTab] = useState<SettingsCategory>(
    requested && categories.some((cat) => cat.id === requested) ? requested : 'appearance',
  );
  const query = useSettingsSearchStore((state) => state.query);
  const clearQuery = useSettingsSearchStore((state) => state.clearQuery);
  const [highlight, setHighlight] = useState<string | null>(null);
  const debouncedQuery = useDebounce(query, 120);
  const results = useMemo(() => searchSettings(debouncedQuery, SETTINGS_INDEX), [debouncedQuery]);
  const searching = debouncedQuery.trim().length > 0;
  const paneRef = useRef<HTMLDivElement>(null);
  usePageEnterMotion(paneRef, activeTab, true);

  const newCategories = useNewSettingsStore((state) => state.categories);
  const highlightNew = useAppSettingsStore((state) => state.values[SETTINGS.HIGHLIGHT_NEW_SETTINGS] === 'true');
  const highlightDays = Number(useAppSettingsStore((state) => state.values[SETTINGS.HIGHLIGHT_NEW_SETTINGS_DAYS]) || 7);
  useEffect(() => {
    useNewSettingsStore.getState().refresh(highlightNew, highlightDays);
  }, [highlightNew, highlightDays]);

  useEffect(() => {
    return () => {
      useSettingsSearchStore.getState().clearQuery();
    };
  }, []);

  const openResult = (entry: SettingEntry) => {
    setActiveTab(entry.category);
    clearQuery();
    setHighlight(getString(entry.title));
  };

  useEffect(() => {
    if (!highlight || searching) return;
    const row = paneRef.current?.querySelector<HTMLElement>(`[data-setting-title="${CSS.escape(highlight)}"]`);
    row?.scrollIntoView({ block: 'center' });
    row?.classList.add('setting-row-highlight');
    const timer = window.setTimeout(() => {
      row?.classList.remove('setting-row-highlight');
      setHighlight(null);
    }, HIGHLIGHT_MS);
    return () => window.clearTimeout(timer);
  }, [highlight, searching]);

  return (
    <div className="mx-auto flex min-h-0 w-full flex-1">
      <nav className="w-56 shrink-0 border-e border-outline-soft overflow-y-auto pt-6 pb-app-chrome px-3 flex flex-col gap-1">
        <h2 className="text-lg font-bold text-chrome-neutral-100 px-3 mb-4">{getString('settings_title')}</h2>
        {categories.map((cat) => (
          <button
            key={cat.id}
            onClick={() => {
              setActiveTab(cat.id);
              clearQuery();
            }}
            className={`px-4 py-2.5 rounded-full flex items-center gap-3 text-sm font-medium transition-colors cursor-pointer ${
              !searching && activeTab === cat.id
                ? 'bg-surface-container-high text-[var(--color-primary)]'
                : 'text-chrome-neutral-400 hover:bg-surface-container-low hover:text-chrome-neutral-200'
            }`}
          >
            <span className="shrink-0">{cat.icon}</span>
            <span className="min-w-0 truncate text-start">{getString(SETTINGS_CATEGORY_LABELS[cat.id])}</span>
            {newCategories.has(cat.id) && (
              <span role="img" aria-label={getString('settings_new_badge')} className="ms-auto h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
            )}
          </button>
        ))}
      </nav>

      <div ref={paneRef} className="flex-1 overflow-y-auto pt-6 pb-app-chrome ps-10 pe-4">
        {searching ? <SettingsSearchResults results={results} onOpen={openResult} /> : children(activeTab)}
      </div>
    </div>
  );
}
