import { useEffect, useState } from 'react';
import { MotionConfig } from 'motion/react';
import { AppShell, type AppTab } from './components/AppShell';
import { OnboardingAndPicker } from './components/OnboardingAndPicker';
import { ProfileProvider, useProfile } from './context/ProfileContext';
import { api } from './lib/api';

function BookManagerRoot() {
  const { activeProfile, loading, error } = useProfile();
  const [activeTab, setActiveTab] = useState<AppTab>('shelf');
  const [unreadCount, setUnreadCount] = useState(0);
  const [ownedCount, setOwnedCount] = useState(0);

  useEffect(() => {
    if (!activeProfile) {
      setUnreadCount(0);
      setOwnedCount(0);
      return;
    }

    let cancelled = false;
    Promise.all([
      api.getNotifications(activeProfile.id),
      api.getBooks(activeProfile.id, { placement: 'owned' }),
    ])
      .then(([notifRes, booksRes]) => {
        if (cancelled) return;
        setUnreadCount(notifRes.unreadCount);
        setOwnedCount(booksRes.books.length);
      })
      .catch(() => {
        // Keep shell functional if background badge counts fail
      });

    return () => {
      cancelled = true;
    };
  }, [activeProfile]);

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
    <AppShell
      activeTab={activeTab}
      onTabChange={setActiveTab}
      unreadCount={unreadCount}
      ownedCount={ownedCount}
      onOpenNotifications={() => setActiveTab('discover')}
      onOpenSettings={() => undefined}
    >
      <section className="mx-auto max-w-6xl space-y-6">
        <div className="theme-surface p-6">
          <h1 className="text-2xl font-extrabold">
            {activeProfile.name}&apos;s{' '}
            {activeTab === 'shelf'
              ? 'Bookshelf'
              : activeTab === 'wishlist'
                ? 'Wishlist'
                : activeTab === 'add'
                  ? 'Scan / Add'
                  : 'Discover'}
          </h1>
          <p className="mt-2 text-sm" style={{ color: 'var(--text-secondary)' }}>
            Illustrated bookshelf workspace ready for upcoming views.
          </p>
        </div>
        <div className="shelf-plank" aria-hidden="true" />
      </section>
    </AppShell>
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
