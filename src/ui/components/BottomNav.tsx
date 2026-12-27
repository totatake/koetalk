import { BookOpenIcon, ClockIcon, MessageCircleIcon, SettingsIcon } from './Icons';

export type NavTab = 'home' | 'phrases' | 'history' | 'settings';

type BottomNavProps = {
  activeTab: NavTab;
  dueCount: number;
  onSelect: (tab: NavTab) => void;
};

export function BottomNav({ activeTab, dueCount, onSelect }: BottomNavProps) {
  return (
    <nav className="bottom-nav" aria-label="メインナビゲーション">
      <button
        id="nav-tab-home"
        type="button"
        className={`bottom-nav__item ${activeTab === 'home' ? 'bottom-nav__item--active' : ''}`}
        onClick={() => onSelect('home')}
        aria-current={activeTab === 'home' ? 'page' : undefined}
      >
        <MessageCircleIcon size={20} />
        <span>練習</span>
      </button>

      <button
        id="nav-tab-phrases"
        type="button"
        className={`bottom-nav__item ${activeTab === 'phrases' ? 'bottom-nav__item--active' : ''}`}
        onClick={() => onSelect('phrases')}
        aria-current={activeTab === 'phrases' ? 'page' : undefined}
      >
        <BookOpenIcon size={20} />
        <span>フレーズ帳</span>
        {dueCount > 0 && (
          <span className="bottom-nav__badge" aria-label={`復習待ち ${dueCount}件`}>
            {dueCount > 9 ? '9+' : dueCount}
          </span>
        )}
      </button>

      <button
        id="nav-tab-history"
        type="button"
        className={`bottom-nav__item ${activeTab === 'history' ? 'bottom-nav__item--active' : ''}`}
        onClick={() => onSelect('history')}
        aria-current={activeTab === 'history' ? 'page' : undefined}
      >
        <ClockIcon size={20} />
        <span>記録</span>
      </button>

      <button
        id="nav-tab-settings"
        type="button"
        className={`bottom-nav__item ${activeTab === 'settings' ? 'bottom-nav__item--active' : ''}`}
        onClick={() => onSelect('settings')}
        aria-current={activeTab === 'settings' ? 'page' : undefined}
      >
        <SettingsIcon size={20} />
        <span>設定</span>
      </button>
    </nav>
  );
}
