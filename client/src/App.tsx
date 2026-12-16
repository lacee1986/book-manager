import { useCallback, useEffect, useRef, useState } from 'react';
import { MotionConfig } from 'motion/react';
import { AppShell, type AppTab } from './components/AppShell';
import { DiscoverView } from './components/DiscoverView';
import { IllustratedShelf } from './components/IllustratedShelf';
import { NotificationDrawer } from './components/NotificationDrawer';
import { OnboardingAndPicker } from './components/OnboardingAndPicker';
import { ParentSettingsModal } from './components/ParentSettingsModal';
import { ScanAndAddView } from './components/ScanAndAddView';
import { WishlistView } from './components/WishlistView';
import { ProfileProvider, useProfile } from './context/ProfileContext';
import { api } from './lib/api';

function BookManagerRoot() {
  const { activeProfile, loading, error } = useProfile();
  const [activeTab, setActiveTab] = useState<AppTab>('shelf');
  const [unreadCount, setUnreadCount] = useState(0);
  const [ownedCount, setOwnedCount] = useState(0);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [discoverRefreshSignal, setDiscoverRefreshSignal] = useState(0);
  const countsRequestRef = useRef(0);

  const profileId = activeProfile?.id;

  const refreshCounts = useCallback(async () => {
    const reqId = ++countsRequestRef.current;
    if (!profileId) {
      setUnreadCount(0);
      setOwnedCount(0);
      return;
    }

    try {
      const [notifRes, booksRes] = await Promise.all([
        api.getNotifications(profileId),
        api.getBooks(profileId, { placement: 'owned' }),
      ]);
      if (reqId !== countsRequestRef.current) return;
      setUnreadCount(notifRes.unreadCount);
      setOwnedCount(booksRes.books.length);
    } catch {
      // Keep shell functional if background badge counts fail
    }
  }, [profileId]);

  useEffect(() => {
    setActiveTab('shelf');
    setNotificationsOpen(false);
    setSettingsOpen(false);
    void refreshCounts();
  }, [refreshCounts]);

  if (loading) {
    return (
      <div className="theme-canvas flex min-h-screen items-center justify-center p-6">
        <div className="theme-surface px-6 py-4 text-sm font-semibold">
          Loading Family Bookshelf...
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="theme-canvas flex min-h-screen items-center justify-center p-6">
        <div role="alert" className="theme-surface max-w-md p-6 text-center">
          <p className="font-bold">Could not load Family Bookshelf</p>
          <p className="mt-2 text-sm" style={{ color: 'var(--text-secondary)' }}>
            {error}
          </p>
        </div>
      </div>
    );
  }

  if (!activeProfile) {
    return <OnboardingAndPicker />;
  }

  return (
    <>
      <AppShell
        activeTab={activeTab}
        onTabChange={setActiveTab}
        unreadCount={unreadCount}
        ownedCount={ownedCount}
        onOpenNotifications={() => setNotificationsOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
      >
        {activeTab === 'shelf' && (
          <IllustratedShelf
            onOpenAdd={() => setActiveTab('add')}
            onBooksCountChange={setOwnedCount}
          />
        )}
        {activeTab === 'wishlist' && (
          <WishlistView
            onOpenAdd={() => setActiveTab('add')}
            onBookMovedToShelf={() => void refreshCounts()}
          />
        )}
        {activeTab === 'add' && (
          <ScanAndAddView onBookAdded={() => void refreshCounts()} />
        )}
        {activeTab === 'discover' && (
          <DiscoverView
            refreshSignal={discoverRefreshSignal}
            onWishlistAdded={() => void refreshCounts()}
          />
        )}
      </AppShell>

      <NotificationDrawer
        open={notificationsOpen}
        onClose={() => setNotificationsOpen(false)}
        onUnreadCountChange={setUnreadCount}
        onWishlistAdded={() => {
          void refreshCounts();
          setDiscoverRefreshSignal((n) => n + 1);
        }}
        onNotificationsChanged={() => setDiscoverRefreshSignal((n) => n + 1)}
      />

      <ParentSettingsModal
        open={settingsOpen}
        onClose={() => {
          setSettingsOpen(false);
          void refreshCounts();
        }}
      />
    </>
  );
}

export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <ProfileProvider>
        <BookManagerRoot />
      </ProfileProvider>
    </MotionConfig>
  );
}

export default App;
