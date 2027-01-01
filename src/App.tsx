/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback, useRef, lazy, Suspense } from 'react';
const CourseQuizView=lazy(()=>import('./components/CourseQuizView.tsx'));
import PracticalView from './components/PracticalView.tsx';
import { PracticalMockView } from './components/PracticalMockView.tsx';
import TournamentsView from './components/TournamentsView.tsx';
import { WorkspacePageBoundary } from './components/WorkspacePageBoundary.tsx';
import { InstallMedAtlas } from './components/InstallMedAtlas.tsx';
import {courseQuizSlug,guestCourseSlug,isMdtSharePath} from './lib/course-quiz-route.ts';
import {setAuthToken} from './lib/api.ts';
import {catalogByContentType} from './lib/lecture-kinds.ts';
import {subjectLibraryTab} from './lib/subject-library.ts';
import {
  BookOpen,
  GraduationCap,
  ClipboardCheck,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldCheck,
  SlidersHorizontal,
  Trophy,
  User,
  X,
} from 'lucide-react';
import { api, subscribeToAuthChanges, subscribeToBookmarkChanges, type UserProfile, type ReviewQuery } from './lib/api.ts';
import { PublicLanding } from './components/PublicLanding.tsx';
import { CompleteProfile } from './components/CompleteProfile.tsx';
import { McqSessionPlayer } from './components/McqSessionPlayer.tsx';
import {
  DashboardView,
  SubjectsAndLecturesView,
  CustomPracticeView,
  MockExamsView,
  BookmarksView,
  ProgressHistoryView,
  ProfileSettingsView,
} from './components/StudentViews.tsx';
import { AdminConsole } from './components/AdminConsole.tsx';
import { tournamentsEnabled, type DailyGoal } from './lib/study-rewards.ts';

const VALID_TABS = [
  'dashboard',
  'subjects',
  'lectures',
  'practical',
  'practical-mocks',
  'short-answers',
  'practice',
  'exams',
  'bookmarks',
  'progress',
  'tournaments',
  'profile',
  'admin',
] as const;

function workspaceNavTab(tab: string) {
  if (tab === 'exams') return 'practice';
  if (tab === 'bookmarks') return 'progress';
  return tab;
}

function resolveWorkspaceTab(tab: string) {
  if (tab === 'tournaments' && !tournamentsEnabled) return 'dashboard';
  return ['subjects', 'short-answers'].includes(tab) ? 'lectures' : tab;
}

function parseCurrentRoute(): { tab: string; sessionId: number | null } {
  if (typeof window === 'undefined') {
    return { tab: 'dashboard', sessionId: null };
  }

  const pathname = window.location.pathname.replace(/^\/+|\/+$/g, '');
  if (courseQuizSlug(window.location.pathname)) return {tab:'course-quiz',sessionId:null};
  const searchParams = new URLSearchParams(window.location.search);

  // Check query params: ?session=8 or ?tab=progress
  const querySession = searchParams.get('session');
  if (querySession && /^\d+$/.test(querySession)) {
    const id = parseInt(querySession, 10);
    if (!isNaN(id) && id > 0) return { tab: 'dashboard', sessionId: id };
  }

  const queryTab = searchParams.get('tab');
  if (queryTab && VALID_TABS.includes(queryTab as any)) {
    return { tab: resolveWorkspaceTab(queryTab), sessionId: null };
  }

  // Check path: /session/8
  const sessionMatch = pathname.match(/^session\/(\d+)$/i);
  if (sessionMatch) {
    const id = parseInt(sessionMatch[1], 10);
    if (!isNaN(id) && id > 0) return { tab: 'dashboard', sessionId: id };
  }

  // Check path: /subjects, /lectures, /progress, etc.
  const firstSegment = pathname.split('/')[0]?.toLowerCase();
  if (firstSegment === 'progress' && searchParams.get('view') === 'bookmarks') {
    return { tab: 'bookmarks', sessionId: null };
  }
  if (firstSegment === 'mock-exams' || (firstSegment === 'practice' && window.location.hash === '#mock-exams')) {
    return { tab: 'exams', sessionId: null };
  }
  if (firstSegment && VALID_TABS.includes(firstSegment as any)) {
    return { tab: resolveWorkspaceTab(firstSegment), sessionId: null };
  }

  return { tab: 'dashboard', sessionId: null };
}

function updateBrowserUrl(tab: string, session: any | null, replace = false, privateSlug?:string|null) {
  if (typeof window === 'undefined') return;

  let targetUrl = '/';
  let targetTitle = 'MedAtlas MCQ';

  if (tab === 'course-quiz' && privateSlug) {
    targetUrl = `/impulse/quiz/${privateSlug}`;
    targetTitle = 'Private quiz · MedAtlas MCQ';
  } else if (session && session.id) {
    targetUrl = `/session/${session.id}`;
    targetTitle = `${session.title || 'MCQ Session'} · MedAtlas MCQ`;
  } else if (tab === 'bookmarks' || tab === 'exams') {
    targetUrl = tab === 'bookmarks' ? '/progress?view=bookmarks' : '/practice#mock-exams';
    targetTitle = tab === 'bookmarks' ? 'Bookmarks · Dashboard · MedAtlas MCQ' : 'Mock exams · Practice quizzes · MedAtlas MCQ';
  } else if (tab && tab !== 'dashboard') {
    targetUrl = `/${tab}`;
    const capitalized = tab === 'progress' ? 'Dashboard' : tab.charAt(0).toUpperCase() + tab.slice(1);
    targetTitle = `${tab === 'practical-mocks' ? 'Mock Exams' : capitalized} · MedAtlas MCQ`;
  }

  document.title = targetTitle;

  const { pathname, search, hash } = window.location;
  if (targetUrl === '/practical-mocks') {
    const exam = new URLSearchParams(search).get('exam');
    if (pathname === '/practical-mocks' && exam) targetUrl += '?exam=' + encodeURIComponent(exam);
  }
  const currentUrl = targetUrl.startsWith('/progress') || targetUrl.startsWith('/practical-mocks') ? pathname + search
    : targetUrl.startsWith('/practice') ? pathname + hash : pathname;
  const previousPath = pathname.replace(/\/+$/, '').toLowerCase();
  const legacySectionUrl = (tab === 'exams' && ['/exams', '/mock-exams'].includes(previousPath))
    || (tab === 'bookmarks' && previousPath === '/bookmarks');
  if (currentUrl !== targetUrl) {
    if (replace || legacySectionUrl) {
      window.history.replaceState({ tab, sessionId: session?.id || null }, targetTitle, targetUrl);
    } else {
      window.history.pushState({ tab, sessionId: session?.id || null }, targetTitle, targetUrl);
    }
  }
}

export default function App() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [initializingAuth, setInitializingAuth] = useState(true);
  const [activeTab, setActiveTab] = useState<string>(() => parseCurrentRoute().tab);
  const [privateSlug,setPrivateSlug]=useState(()=>typeof window==='undefined'?null:courseQuizSlug(window.location.pathname));
  useEffect(() => {
    if (!user || user.profileCompleted === false) return;
    const next = new URLSearchParams(window.location.search).get('next');
    if (next && /^\/impulse\/quiz\/[A-Za-z0-9_-]{20,64}$/.test(next)) window.location.assign(next);
  }, [user]);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      if (window.innerWidth < 1024) return false;
      let saved: string | null = null;
      try { saved = localStorage.getItem('sidebar_open'); } catch {}
      if (saved !== null) return saved === 'true';
      return window.innerWidth >= 1024;
    }
    return true;
  });

  const toggleSidebar = () => {
    setSidebarOpen((prev) => {
      const next = !prev;
      try {
        if (window.innerWidth >= 1024) localStorage.setItem('sidebar_open', String(next));
      } catch {}
      return next;
    });
  };

  const [catalog, setCatalog] = useState<any | null>(null);
  const [loadingCatalog, setLoadingCatalog] = useState(true);

  const [dashboardData, setDashboardData] = useState<any | null>(null);
  const [loadingDashboard, setLoadingDashboard] = useState(false);

  const [bookmarksData, setBookmarksData] = useState<any | null>(null);
  const [adminData, setAdminData] = useState<any | null>(null);
  const [loadingAdmin, setLoadingAdmin] = useState(false);

  const [activeSession, setActiveSession] = useState<any | null>(null);
  const [sessionShortfall, setSessionShortfall] = useState<string | null>(null);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [authRedirectError, setAuthRedirectError] = useState<string | null>(null);
  const [authConnectionError, setAuthConnectionError] = useState<string | null>(null);
  const [authRetryVersion, setAuthRetryVersion] = useState(0);
  const [selectedSubjectId, setSelectedSubjectId] = useState<number | 'all'>('all');
  const dashboardOwnerRef = useRef<string|null>(null);
  const dashboardRequestId = useRef(0);
  const currentUserUid = user?.uid;
  const handleDailyGoalChange = useCallback((dailyGoal: DailyGoal) => {
    if (dashboardOwnerRef.current === currentUserUid) {
      setDashboardData((previous: any) => previous && { ...previous, dailyGoal });
    }
  }, [currentUserUid]);

  const catalogLoadedRef = useRef(false);
  const loadCatalog = useCallback(async (force = false) => {
    if (!force && catalogLoadedRef.current) return;
    setLoadingCatalog(true);
    try {
      const data = await api.getCatalog();
      setCatalog(data);
      catalogLoadedRef.current = true;
    } catch (err: any) {
      console.error('Failed to load catalog:', err);
    } finally {
      setLoadingCatalog(false);
    }
  }, []);

  const loadStudentWorkspaceData = useCallback(async (silent = false) => {
    const requestId = ++dashboardRequestId.current;
    if (!silent) setLoadingDashboard(true);
    try {
      const dash = await api.getDashboard();
      if (requestId === dashboardRequestId.current) setDashboardData(dash);
    } catch (err: any) {
      console.error('Error loading dashboard data:', err);
    } finally {
      if (!silent) setLoadingDashboard(false);
    }
  }, []);

  const [loadingBookmarks, setLoadingBookmarks] = useState(false);
  const [bookmarksError, setBookmarksError] = useState<string | null>(null);
  const [includeBookmarkReview, setIncludeBookmarkReview] = useState(false);
  const [reviewQuery, setReviewQuery] = useState<ReviewQuery>({ page: 1, status: 'all' });
  const reviewQueryKey = JSON.stringify(reviewQuery);
  const [bookmarkRevision, setBookmarkRevision] = useState(0);
  const invalidateBookmarks = useCallback(() => {
    setBookmarksData(null);
    setBookmarkRevision(revision => revision + 1);
  }, []);

  const loadAdminData = useCallback(async () => {
    setLoadingAdmin(true);
    try {
      const data = await api.getAdminOverview();
      setAdminData(data);
    } catch (err: any) {
      setGlobalError(err.message || 'Failed to load admin console.');
    } finally {
      setLoadingAdmin(false);
    }
  }, []);

  useEffect(() => {
    loadCatalog();
    const unsubscribe = subscribeToAuthChanges(
      (resolvedUser) => {
        if (resolvedUser) {
          setAuthRedirectError(null);
          const route = parseCurrentRoute();
          setPrivateSlug(courseQuizSlug(window.location.pathname));
          setActiveTab(route.tab || 'dashboard');
        }
        setUser(resolvedUser);
        setAuthConnectionError(null);
        setInitializingAuth(false);
      },
      (error) => {
        setAuthRedirectError(error.message || 'Google sign-in via redirect could not be completed.');
        setInitializingAuth(false);
      },
      error => { setAuthConnectionError(error.message); setInitializingAuth(false); }
    );
    return () => unsubscribe();
  }, [loadCatalog, authRetryVersion]);

  useEffect(() => {
    const syncLogin = (event: StorageEvent) => {
      if (event.storageArea !== window.localStorage ||
          (event.key !== 'medatlas_session_token' && event.key !== null)) return;
      // Revalidate when a signed-out tab receives a login, or another tab logs
      // out. Ignore routine token refreshes in signed-in tabs to avoid a loop.
      if ((!user && event.newValue) || (user && !event.newValue)) {
        setInitializingAuth(true);
        setAuthRetryVersion(version => version + 1);
      }
    };
    window.addEventListener('storage', syncLogin);
    return () => window.removeEventListener('storage', syncLogin);
  }, [user]);

  useEffect(() => {
    if (user && user.profileCompleted !== false && activeTab !== 'course-quiz' && dashboardOwnerRef.current !== user.uid) {
      dashboardOwnerRef.current = user.uid;
      loadStudentWorkspaceData();
    }
  }, [user, activeTab, loadStudentWorkspaceData]);

  useEffect(() => subscribeToBookmarkChanges(invalidateBookmarks), [invalidateBookmarks]);
  useEffect(() => {
    if (activeTab !== 'bookmarks') setIncludeBookmarkReview(false);
  }, [activeTab]);

  const bookmarkOwner = user?.profileCompleted === false ? undefined : user?.uid;
  const bookmarksVisible = activeTab === 'bookmarks' && !activeSession;
  const hasBookmarkData = bookmarksData?.owner === bookmarkOwner && bookmarksData != null &&
    (includeBookmarkReview ? bookmarksData.reviewKey === reviewQueryKey : bookmarksData.savedLoaded);
  useEffect(() => {
    if (!bookmarkOwner || !bookmarksVisible || hasBookmarkData) return;
    let current = true;
    setLoadingBookmarks(true);
    setBookmarksError(null);
    api.getBookmarks(!includeBookmarkReview, includeBookmarkReview ? reviewQuery : undefined).then(data => {
      if (current) setBookmarksData((previous: any) => {
        const retained = previous?.owner === bookmarkOwner ? previous : {};
        return includeBookmarkReview ? { ...retained, ...data, bookmarks: retained.bookmarks || [],
          savedLoaded: retained.savedLoaded === true, owner: bookmarkOwner, reviewKey: reviewQueryKey } :
          { ...retained, ...data, answeredQuestions: retained.answeredQuestions || [], reviewPagination: retained.reviewPagination,
            owner: bookmarkOwner, savedLoaded: true };
      });
    }).catch(error => {
      if (current) setBookmarksError(error.message || 'Could not load bookmarks. Please retry.');
    }).finally(() => {
      if (current) setLoadingBookmarks(false);
    });
    return () => { current = false; };
  }, [bookmarkOwner, bookmarksVisible, hasBookmarkData, includeBookmarkReview, bookmarkRevision, reviewQueryKey]);

  // Lazy-load full admin console only when the Admin tab is active
  useEffect(() => {
    if (user?.role === 'admin' && user.profileCompleted !== false && activeTab === 'admin' && !adminData) {
      loadAdminData();
    }
  }, [user, activeTab, adminData, loadAdminData]);

  // Restore active session directly from URL path (/session/:id) or localStorage
  useEffect(() => {
    if (!user || user.profileCompleted === false || activeSession) return;
    try {
      const route = parseCurrentRoute();
      if (route.tab === 'course-quiz') return;
      let targetSessionId = route.sessionId;
      if (!targetSessionId) {
        const activeIdStr = localStorage.getItem('medatlas_active_session_id');
        if (activeIdStr) targetSessionId = parseInt(activeIdStr, 10);
      }

      if (targetSessionId && !isNaN(targetSessionId) && targetSessionId > 0) {
        api.getSession(targetSessionId)
          .then((res) => {
            if (res.session && (res.session.status === 'in_progress' || route.sessionId)) {
              setActiveSession(res.session);
            } else {
              localStorage.removeItem('medatlas_active_session_id');
            }
          })
          .catch(() => {
            localStorage.removeItem('medatlas_active_session_id');
          });
      }
    } catch {}
  }, [user]);

  // Sync activeSession ID to localStorage so progress is retained if browser closes
  useEffect(() => {
    if (activeTab === 'course-quiz') return;
    try {
      if (activeSession && activeSession.status === 'in_progress') {
        localStorage.setItem('medatlas_active_session_id', String(activeSession.id));
      } else if (!activeSession || activeSession.status === 'completed') {
        localStorage.removeItem('medatlas_active_session_id');
      }
    } catch {}
  }, [activeSession, activeTab]);

  // Keep the browser address bar and history in sync with active tab and active session
  useEffect(() => {
    if (!user || user.profileCompleted === false || initializingAuth) return;
    updateBrowserUrl(activeTab, activeSession, false, privateSlug);
  }, [activeTab, activeSession, user, initializingAuth, privateSlug]);

  useEffect(() => {
    if (!user || activeSession || (activeTab !== 'practice' && activeTab !== 'exams')) return;
    const id = activeTab === 'exams' ? 'mock-exams' : 'practice-quizzes';
    document.getElementById(id)?.scrollIntoView?.({ block: 'start' });
  }, [activeTab, activeSession, user]);

  // Handle browser native Back and Forward navigation buttons
  useEffect(() => {
    const handlePopState = () => {
      if (!user || user.profileCompleted === false) return;
      const route = parseCurrentRoute();
      setPrivateSlug(courseQuizSlug(window.location.pathname));
      if (route.sessionId) {
        api.getSession(route.sessionId)
          .then((res) => {
            setActiveSession(res.session);
            setSessionShortfall(null);
          })
          .catch(() => {
            setActiveSession(null);
            setActiveTab('dashboard');
            updateBrowserUrl('dashboard', null, true);
            loadStudentWorkspaceData(true);
          });
      } else {
        setActiveSession(null);
        setActiveTab(route.tab);
        if (activeSession || workspaceNavTab(route.tab) !== workspaceNavTab(activeTab)) {
          loadStudentWorkspaceData(true);
        }
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [activeSession, activeTab, loadStudentWorkspaceData, user]);

  const handleAuthenticated = (loggedInUser: UserProfile, initialTab?: string) => {
    setUser(loggedInUser);
    const route = parseCurrentRoute();
    setPrivateSlug(courseQuizSlug(window.location.pathname));
    const keepDestination = route.tab === 'course-quiz' || route.tab === 'practical-mocks';
    setActiveTab(keepDestination ? route.tab : initialTab || route.tab || 'dashboard');
    setGlobalError(null);
    setAuthRedirectError(null);
  };

  const handleLogout = async () => {
    try {
      localStorage.removeItem('medatlas_active_session_id');
    } catch {}
    await api.logout();
    setUser(null);
    setActiveSession(null);
    setDashboardData(null);
    dashboardOwnerRef.current = null;
    setBookmarksData(null);
    setAdminData(null);
    const returningToQuiz = activeTab === 'course-quiz' && Boolean(privateSlug);
    setActiveTab(returningToQuiz?'course-quiz':'dashboard');
    if(!returningToQuiz){setPrivateSlug(null);updateBrowserUrl('dashboard', null, true);}
  };

  const handleStartSession = async (params: any) => {
    setGlobalError(null);
    try {
      const res = await api.startSession(params);
      setActiveSession(res.session);
      setSessionShortfall(res.shortfallNotice);
      return true;
    } catch (err: any) {
      setGlobalError(err.message || 'Could not start question session.');
      return false;
    }
  };

  const handleOpenExistingSession = async (sessionId: number, review = false) => {
    setGlobalError(null);
    try {
      const res = await api.getSession(sessionId, review);
      setActiveSession(review?{...res.session,reviewOnly:true}:res.session);
      setSessionShortfall(null);
    } catch (err: any) {
      setGlobalError(err.message || 'Could not load session.');
    }
  };

  const handleResetLectureProgress = async (lectureId: number) => {
    const result = await api.resetLectureProgress(lectureId);
    if (!result.success) throw new Error('Could not reset progress.');

    // Clear the stale card immediately after the server confirms deletion.
    setDashboardData((previous: any) => previous && ({
      ...previous,
      subjectProgress: previous.subjectProgress?.map((subject: any) => ({
        ...subject,
        lectures: subject.lectures?.filter((lecture: any) => lecture.lectureId !== lectureId),
      })),
      history: previous.history?.filter((session: any) => !result.resetSessionIds?.includes(session.id)),
    }));
    setActiveSession(null);
    invalidateBookmarks();
    await loadStudentWorkspaceData(true);
  };

  if (!user && activeTab === 'course-quiz' && privateSlug && (privateSlug === guestCourseSlug || isMdtSharePath(privateSlug))) {
    return <main className="ma-workspace min-h-screen bg-slate-50 p-4 sm:p-8"><div className="mx-auto max-w-5xl"><p className="mb-6 text-xl font-bold">MedAtlas</p><Suspense fallback={<p role="status">Opening exam…</p>}><CourseQuizView slug={privateSlug} guestAccess onSignIn={()=>{setAuthToken(null);setUser(null);}}/></Suspense></div></main>;
  }

  if (authConnectionError) {
    return <main className="ma-workspace min-h-screen flex items-center justify-center p-6">
      <div className="bg-white border border-slate-200 rounded-2xl p-8 max-w-md space-y-4">
        <h1 className="text-xl font-bold">Connection unavailable</h1>
        <p role="alert" className="text-sm text-slate-600">{authConnectionError}</p>
        <button type="button" onClick={() => { setAuthConnectionError(null); setInitializingAuth(true); setAuthRetryVersion(version => version + 1); }} className="bg-[var(--ma-brand)] text-white px-4 py-2 rounded-lg text-sm font-semibold">Retry connection</button>
      </div>
    </main>;
  }
  if (initializingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] text-slate-600 text-sm">
        Loading MedAtlas MCQ...
      </div>
    );
  }

  if (!user) {
    return (
      <PublicLanding
        catalog={catalog}
        loadingCatalog={loadingCatalog}
        onAuthenticated={handleAuthenticated}
        initialAuthError={authRedirectError}
        requireSignIn={activeTab === 'course-quiz'}
      />
    );
  }

  if (user.profileCompleted === false) {
    return <CompleteProfile onCompleted={setUser} onLogout={handleLogout} />;
  }

  const navItems = [
    { id: 'dashboard', label: 'Home', icon: LayoutDashboard },
    { id: 'lectures', label: 'Lectures', icon: BookOpen },
    { id: 'practical', label: 'Practical', icon: GraduationCap },
    { id: 'practical-mocks', label: 'Mock Exams', icon: ClipboardCheck },
    { id: 'practice', label: 'Practice quizzes', icon: SlidersHorizontal },
    { id: 'progress', label: 'Dashboard', icon: History },
    ...(tournamentsEnabled ? [{ id: 'tournaments', label: 'Tournaments', icon: Trophy }] : []),
    { id: 'profile', label: 'Profile & Settings', icon: User },
  ];

  if (user.role === 'admin') {
    navItems.push({ id: 'admin', label: 'Admin Console', icon: ShieldCheck });
  }
  const activeNavTab = workspaceNavTab(activeTab);

  return (
    <div className="ma-workspace min-h-screen flex text-slate-900 relative">
      <a href="#workspace-content" className="ma-skip-link">Skip to content</a>
      {/* Mobile Backdrop Overlay when side panel is open */}
      {sidebarOpen && (
        <div
          className="lg:hidden fixed inset-0 z-40 bg-slate-900/40 backdrop-blur-xs transition-opacity cursor-pointer"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Side Panel Navigation (Collapsible on all screen sizes) */}
      <aside
        id="workspace-navigation"
        inert={!sidebarOpen}
        style={{ transform: sidebarOpen ? 'translateX(0)' : 'translateX(-100%)', visibility: sidebarOpen ? 'visible' : 'hidden' }}
        className="fixed inset-y-0 left-0 z-50 w-64 bg-white border-r border-slate-200 flex flex-col transition-transform duration-300 ease-in-out shadow-xl lg:shadow-none"
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <span className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
            MedAtlas MCQ
          </span>
          <button
            type="button"
            onClick={() => {
              setSidebarOpen(false);
              try {
                localStorage.setItem('sidebar_open', 'false');
              } catch {}
            }}
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
            title="Close side panel"
            aria-label="Close side panel"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
        </div>

        <nav
          aria-label="Student Workspace Navigation"
          className="flex-1 px-3 py-4 space-y-1 overflow-y-auto"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = !activeSession && activeNavTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  try {
                    localStorage.removeItem('medatlas_active_session_id');
                  } catch {}
                  if (activeSession) {
                    loadStudentWorkspaceData(true);
                  }
                  setActiveSession(null);
                  setActiveTab(item.id);
                  if (item.id === 'lectures') {
                    setSelectedSubjectId('all');
                  }
                  setGlobalError(null);
                  if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                    setSidebarOpen(false);
                  }
                }}
                aria-current={isActive ? 'page' : undefined}
                className={`ma-nav-item w-full flex items-center gap-3 px-3.5 py-2.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  isActive
                    ? 'bg-sky-50 text-[var(--ma-brand)] font-semibold'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>{isActive && <span className="ma-nav-indicator" aria-hidden="true" />}
              </button>
            );
          })}
          <a href="https://t.me/MedAtlasMCQ" target="_blank" rel="noopener noreferrer" className="ma-nav-item flex items-center gap-3 px-3.5 py-2.5 text-xs font-medium text-slate-600 hover:text-[var(--ma-brand)] rounded-lg"><svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M21.7 3.2 18.4 20c-.2 1.2-.9 1.5-1.8.9l-5-3.7-2.4 2.3c-.3.3-.5.5-1 .5l.4-5.1 9.3-8.4c.4-.4-.1-.6-.6-.3L5.8 13.4.9 11.9c-1.1-.3-1.1-1.1.2-1.6L20.3 2.9c.9-.3 1.6.2 1.4.3Z"/></svg>Telegram channel<span className="sr-only"> (opens in a new tab)</span></a>
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-3 text-xs">
          <InstallMedAtlas className="ma-text-button min-h-9 px-2" />
          <div className="px-2">
            <p className="font-bold text-slate-900 truncate">{user.displayName}</p>
            <p className="text-slate-500 truncate">{user.email}</p>
            <p className="text-[11px] font-mono-tabular text-slate-400 uppercase mt-0.5">
              {user.role === 'admin' ? 'Platform Administrator' : 'Medical Student'} · Free Trial
            </p>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 py-2 px-3 text-xs font-semibold text-slate-700 hover:text-red-700 bg-slate-100 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area (Smoothly expands to full width when sidebar is closed) */}
      <div
        className={`flex-1 flex flex-col min-w-0 transition-all duration-300 ease-in-out ${
          sidebarOpen ? 'lg:pl-64' : 'lg:pl-0'
        }`}
      >
        {/* Top Workspace Header */}
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200 px-4 sm:px-6 py-3.5 flex items-center justify-between gap-4 sm:gap-8">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            {/* Side Panel Toggle Button */}
            <button
              type="button"
              aria-label={sidebarOpen ? 'Close side panel' : 'Open side panel'}
              aria-expanded={sidebarOpen}
              aria-controls="workspace-navigation"
              title={sidebarOpen ? 'Close side panel' : 'Open side panel'}
              onClick={toggleSidebar}
              className="h-11 w-11 touch-manipulation text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer shrink-0 flex items-center justify-center"
            >
              {sidebarOpen ? (
                <PanelLeftClose className="pointer-events-none w-5 h-5 text-slate-700" />
              ) : (
                <PanelLeftOpen className="pointer-events-none w-5 h-5 text-slate-700" />
              )}
            </button>
            <span className="text-sm font-semibold text-slate-700 truncate">
              {activeSession
                ? `Active Session / ${activeSession.title}`
                : `Workspace / ${
                    activeTab === 'course-quiz' ? 'Private quiz' : navItems.find((n) => n.id === activeNavTab)?.label || 'Dashboard'
                  }`}
            </span>
          </div>

          <div className="hidden md:flex items-center gap-6 text-xs text-slate-500 font-mono-tabular">
            <span>{user.displayName}</span>
            <span>·</span>
            <span>
              {user.role === 'admin' ? 'Administrator Access' : 'Access: Free Trial Unlocked'}
            </span>
          </div>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handleLogout}
              className="px-3.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign Out
            </button>
          </div>
        </header>

        {/* Workspace Viewport */}
        <main id="workspace-content" tabIndex={-1} className={`ma-workspace-main flex-1 w-full mx-auto ${activeSession ? 'ma-session-main max-w-[1536px] px-2 sm:px-4 py-2 sm:py-3' : 'max-w-6xl px-4 sm:px-6 lg:px-8 py-8'}`}>
          {globalError && (
            <div
              role="alert"
              className="mb-6 p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-center justify-between"
            >
              <span>{globalError}</span>
              <button
                type="button"
                onClick={() => setGlobalError(null)}
                className="font-semibold underline ml-4 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {activeTab === 'course-quiz' && privateSlug ? (
            <Suspense fallback={<p role="status">Opening your private quiz…</p>}><CourseQuizView key={`${user.uid}:${privateSlug}`} slug={privateSlug} onSignIn={()=>{setAuthToken(null);setUser(null);}}/></Suspense>
          ) : activeSession ? (
            <McqSessionPlayer
              key={activeSession.id}
              initialSession={activeSession}
              onResetLectureProgress={handleResetLectureProgress}
              shortfallNotice={sessionShortfall}
              onExit={() => {
                setActiveSession(null);
                loadStudentWorkspaceData(true);
              }}
              onSessionCompleted={(completed) => {
                setActiveSession(completed);
                invalidateBookmarks();
              }}
            />
          ) : (
            <>
              {activeTab === 'dashboard' && (
                <DashboardView
                  dashboardData={dashboardData}
                  loading={loadingDashboard}
                  onStartQuickSession={handleStartSession}
                  onOpenSession={handleOpenExistingSession}
                  onNavigateTab={setActiveTab}
                  onDailyGoalChange={handleDailyGoalChange}
                  onOpenSubject={(subjectId) => {
                    setSelectedSubjectId(subjectId);
                    const subject = catalog?.subjects?.find((item: any) => item.id === subjectId)
                      ?? dashboardData?.subjectProgress?.find((item: any) => item.subjectId === subjectId);
                    setActiveTab(subjectLibraryTab(subject?.title ?? ''));
                  }}
                />
              )}

              {tournamentsEnabled && activeTab === 'tournaments' && (
                <WorkspacePageBoundary key={`tournaments:${user.uid}`} pageName="Tournaments">
                  <TournamentsView key={user.uid} isAdmin={user.role === 'admin'}
                    onStudy={() => { setSelectedSubjectId('all'); setActiveTab('lectures'); }} />
                </WorkspacePageBoundary>
              )}

              {activeTab === 'lectures' && (
                <SubjectsAndLecturesView
                  catalog={catalogByContentType(catalog,'lecture')}
                  dashboardData={dashboardData}
                  initialSelectedSubjectId={selectedSubjectId}
                  onStartSession={handleStartSession}
                  onOpenSession={handleOpenExistingSession}
                  onResetProgress={handleResetLectureProgress}
                  onRefresh={() => {
                    loadStudentWorkspaceData();
                    loadCatalog(true);
                  }}
                  isAdmin={user?.role === 'admin'}
                />
              )}



              {activeTab === 'practical' && (
                <WorkspacePageBoundary key="practical" pageName="Practical">
                  {catalog ? (
                    <PracticalView catalog={catalog} dashboardData={dashboardData}
                      initialSelectedSubjectId={selectedSubjectId} onStartSession={handleStartSession}
                      onOpenSession={handleOpenExistingSession} onResetProgress={handleResetLectureProgress}
                      isAdmin={user.role === 'admin'} onRefresh={() => { loadStudentWorkspaceData(); loadCatalog(true); }} />
                  ) : loadingCatalog ? (
                    <p className="ma-dashboard-panel text-sm" role="status">Loading practical sections…</p>
                  ) : (
                    <div className="ma-dashboard-panel space-y-3 text-sm" role="alert">
                      <p>Couldn’t load the practical sections.</p>
                      <button type="button" className="ma-text-button min-h-9" onClick={() => loadCatalog()}>Try again</button>
                    </div>
                  )}
                </WorkspacePageBoundary>
              )}

              {activeTab === 'practical-mocks' && <WorkspacePageBoundary key="practical-mocks" pageName="Mock Exams">
                <PracticalMockView key={user.uid} isAdmin={user.role === 'admin'} />
              </WorkspacePageBoundary>}

              {activeNavTab === 'practice' && (
                <div className="max-w-4xl space-y-8">
                  <CustomPracticeView catalog={catalog} onStartSession={handleStartSession}
                    onShowMockExams={() => setActiveTab('exams')} />
                  <MockExamsView
                    catalog={catalog}
                    dashboardData={dashboardData}
                    onStartSession={handleStartSession}
                    onOpenSession={handleOpenExistingSession}
                    onRefresh={loadStudentWorkspaceData}
                  />
                </div>
              )}

              {activeNavTab === 'progress' && (
                <ProgressHistoryView
                  dashboardData={dashboardData}
                  onOpenSession={handleOpenExistingSession}
                  navigation={
                    <nav aria-label="Dashboard sections" className="ma-segmented-control w-fit">
                      <button type="button" className="px-4 text-sm font-semibold" aria-pressed={activeTab === 'progress'}
                        onClick={() => setActiveTab('progress')}>Sessions</button>
                      <button type="button" className="px-4 text-sm font-semibold" aria-pressed={activeTab === 'bookmarks'}
                        onClick={() => setActiveTab('bookmarks')}>Bookmarks</button>
                    </nav>
                  }
                  bookmarks={activeTab === 'bookmarks' ? (
                    <BookmarksView
                      loading={!hasBookmarkData && (loadingBookmarks || !bookmarksError)}
                      error={hasBookmarkData ? null : bookmarksError}
                      bookmarksData={bookmarksData?.owner === bookmarkOwner ? bookmarksData : null}
                      catalog={catalog}
                      onRefresh={invalidateBookmarks}
                      onLoadReview={query => { setReviewQuery(query); setIncludeBookmarkReview(true); }}
                      onLoadSaved={() => setIncludeBookmarkReview(false)}
                    />
                  ) : undefined}
                />
              )}

              {activeTab === 'profile' && (
                <ProfileSettingsView
                  user={user}
                  onUserUpdated={(updatedUser) => setUser(updatedUser)}
                  onAccountDeleted={handleLogout}
                />
              )}

              {activeTab === 'admin' && user.role === 'admin' && (
                <AdminConsole
                  adminData={adminData}
                  loading={loadingAdmin}
                  onDocumentSecurityUpdated={(documentSecurity) => setAdminData((previous: any) => previous ? {...previous, documentSecurity} : previous)}
                  onRefresh={() => {
                    loadAdminData();
                    loadCatalog(true);
                  }}
                />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
