/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Suspense, lazy, useEffect } from "react";
import { RouterProvider, createBrowserRouter, Navigate, Outlet, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import { ThemeProvider, useTheme } from "./providers/ThemeProvider";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Skeleton } from "./components/ui/skeleton";
import { ProtectedRoute } from "./components/auth/ProtectedRoute";
import { useAuthStore } from "./stores/authStore";
import { AnimatePresence, motion } from "motion/react";
import WorkspaceLayout from "./layouts/WorkspaceLayout";

// Helper for resilient lazy imports with in-memory backoff and time-scoped reload guard
const CHUNK_RELOAD_KEY = "page_reloaded_for_chunk_error_at";
const CHUNK_RELOAD_COOLDOWN_MS = 15_000;

function isDynamicImportError(error: unknown): boolean {
  const msg = String((error as any)?.message || error || "");
  return (
    msg.includes("Failed to fetch dynamically imported module") ||
    msg.includes("Importing a module script failed") ||
    msg.includes("Loading chunk") ||
    msg.includes("ChunkLoadError")
  );
}

function lazyWithRetry<T extends React.ComponentType<any>>(factory: () => Promise<{ default: T }>) {
  return lazy(async () => {
    const delays = [0, 250, 750, 1500];
    let lastError: unknown;

    for (let attempt = 0; attempt < delays.length; attempt++) {
      if (delays[attempt] > 0) {
        await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
      }
      try {
        const component = await factory();
        try {
          window.sessionStorage.removeItem(CHUNK_RELOAD_KEY);
          window.sessionStorage.removeItem("page_reloaded_for_chunk_error");
        } catch {
          // ignore storage errors
        }
        return component;
      } catch (error) {
        lastError = error;
        if (!isDynamicImportError(error)) {
          throw error;
        }
      }
    }

    try {
      const lastReloadAt = Number(window.sessionStorage.getItem(CHUNK_RELOAD_KEY) || "0");
      if (!lastReloadAt || Date.now() - lastReloadAt > CHUNK_RELOAD_COOLDOWN_MS) {
        window.sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
        window.location.reload();
        return new Promise<{ default: T }>(() => {});
      }
    } catch {
      // ignore storage errors and fall through to throw
    }

    throw lastError;
  });
}

// Secondary layouts - Lazy loaded for code splitting (WorkspaceLayout is imported statically for instant shell stability)
const AdminLayout = lazyWithRetry(() => import("./layouts/AdminLayout"));
const PublicLayout = lazyWithRetry(() => import("./layouts/PublicLayout"));

// Lazy-loaded pages
const LandingPage = lazyWithRetry(() => import("./pages/Landing"));
const FoundersPage = lazyWithRetry(() => import("./pages/public/FoundersPage"));
const ResourcesPage = lazyWithRetry(() => import("./pages/public/ResourcesPage"));
const PricingPage = lazyWithRetry(() => import("./pages/public/PricingPage"));
const BookDemoPage = lazyWithRetry(() => import("./pages/public/BookDemoPage"));
const TrustCenterPage = lazyWithRetry(() => import("./pages/TrustCenter"));
const TermsPage = lazyWithRetry(() => import("./pages/public/TermsPage"));
const PrivacyPage = lazyWithRetry(() => import("./pages/public/PrivacyPage"));

const Login = lazyWithRetry(() => import("./pages/auth/Login"));
const Register = lazyWithRetry(() => import("./pages/auth/Register"));
const AcceptInvite = lazyWithRetry(() => import("./pages/auth/AcceptInvite"));
const ForgotPassword = lazyWithRetry(() => import("./pages/auth/ForgotPassword"));
const ResetPassword = lazyWithRetry(() => import("./pages/auth/ResetPassword"));
const SsoCallback = lazyWithRetry(() => import("./pages/auth/SsoCallback"));
const WorkspaceDashboard = lazyWithRetry(() => import("./pages/workspace/Dashboard"));
const WorkspaceProjects = lazyWithRetry(() => import("./pages/workspace/Projects"));
const WorkspaceProjectDetail = lazyWithRetry(() => import("./pages/workspace/ProjectDetail"));
const WorkspaceSettings = lazyWithRetry(() => import("./pages/workspace/Settings"));
const WorkspaceOrganization = lazyWithRetry(() => import("./pages/workspace/Organization"));
const AdminDashboard = lazyWithRetry(() => import("./pages/admin/Dashboard"));
const AdminUsers = lazyWithRetry(() => import("./pages/admin/Users"));
const AdminPlans = lazyWithRetry(() => import("./pages/admin/Plans"));
const AdminAuditLogs = lazyWithRetry(() => import("./pages/admin/AuditLogs"));
const AdminSystem = lazyWithRetry(() => import("./pages/admin/System"));
const AdminDatasets = lazyWithRetry(() => import("./pages/admin/Datasets"));
const AdminProjects = lazyWithRetry(() => import("./pages/admin/Projects"));
const AdminRoles = lazyWithRetry(() => import("./pages/admin/Roles"));

const WorkspaceDatasets = lazyWithRetry(() => import("./pages/workspace/Datasets"));
const NotFound = lazyWithRetry(() => import("./pages/NotFound"));
const WorkspaceDatasetDetail = lazyWithRetry(() => import("./pages/workspace/DatasetDetail"));
const AIAnalyst = lazyWithRetry(() => import("./pages/workspace/AIAnalyst"));
const AIChat = lazyWithRetry(() => import("./pages/workspace/AIChat"));
const Predictions = lazyWithRetry(() => import("./pages/workspace/Predictions"));
const Forecasting = lazyWithRetry(() => import("./pages/workspace/Forecasting"));
const ExecutiveReports = lazyWithRetry(() => import("./pages/workspace/ExecutiveReports"));
const Notebooks = lazyWithRetry(() => import("./pages/workspace/Notebooks"));
const DashboardsBuilder = lazyWithRetry(() => import("./pages/workspace/DashboardsBuilder"));

// Reusable high-fidelity skeleton screen loaders

const WorkspacePageLoader = () => (
  <div className="w-full space-y-6 animate-pulse p-1 md:p-2">
    <div className="flex flex-col gap-2">
      <Skeleton className="h-3.5 w-24 bg-zinc-800/70" />
      <Skeleton className="h-7 w-52 bg-zinc-800" />
      <Skeleton className="h-3.5 w-80 max-w-full bg-zinc-900" />
    </div>

    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {[1, 2, 3, 4].map((i) => (
        <div key={i} className="border border-zinc-800/80 rounded-xl p-4 space-y-3 bg-[#111114]">
          <Skeleton className="h-3 w-20 bg-zinc-800/70" />
          <Skeleton className="h-7 w-24 bg-zinc-800" />
        </div>
      ))}
    </div>

    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
      <div className="lg:col-span-2 border border-zinc-800/80 rounded-xl p-5 space-y-4 bg-[#111114]">
        <div className="flex items-center justify-between border-b border-zinc-800/80 pb-4">
          <div className="space-y-2">
            <Skeleton className="h-4 w-36 bg-zinc-800" />
            <Skeleton className="h-3 w-56 max-w-full bg-zinc-900" />
          </div>
          <Skeleton className="h-8 w-24 rounded-lg bg-zinc-800" />
        </div>
        <div className="space-y-3.5">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="flex items-center justify-between py-2 border-b border-zinc-800/60 last:border-0">
              <div className="space-y-1.5">
                <Skeleton className="h-3.5 w-36 bg-zinc-800" />
                <Skeleton className="h-2.5 w-24 bg-zinc-900" />
              </div>
              <Skeleton className="h-5 w-16 rounded-md bg-zinc-800/80" />
            </div>
          ))}
        </div>
      </div>

      <div className="border border-zinc-800/80 rounded-xl p-5 space-y-4 bg-[#111114]">
        <Skeleton className="h-4 w-28 bg-zinc-800" />
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="p-3 border border-zinc-800/70 rounded-lg space-y-2 bg-[#09090b]">
              <Skeleton className="h-3 w-28 bg-zinc-800" />
              <Skeleton className="h-2.5 w-full bg-zinc-900" />
            </div>
          ))}
        </div>
      </div>
    </div>
  </div>
);

import { BrandLoader } from "./components/layout/BrandLoader";

// Reusable dynamic layout loader
const PageLoader = () => {
  const isWorkspaceOrAdmin = typeof window !== 'undefined' && 
    (window.location.pathname.startsWith('/workspace') || window.location.pathname.startsWith('/admin'));

  return (
    <div className="w-full">
      {isWorkspaceOrAdmin ? (
        <div className="max-w-7xl mx-auto px-4 md:px-8 py-6">
          <WorkspacePageLoader />
        </div>
      ) : (
        <BrandLoader />
      )}
    </div>
  );
};


function RootLayout() {
  return <Outlet />;
}


const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5, // 5 minutes fresh cache
      gcTime: 1000 * 60 * 30, // 30 minutes garbage collection hold
      retry: 1,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    },
  },
});

const router = createBrowserRouter([
  {
    element: <RootLayout />,
    children: [
      {
        element: <Suspense fallback={<PageLoader />}><PublicLayout /></Suspense>,
        children: [
      {
        path: "/",
        element: <Suspense fallback={<PageLoader />}><LandingPage /></Suspense>,
      },
      {
        path: "/founders",
        element: <Suspense fallback={<PageLoader />}><FoundersPage /></Suspense>,
      },
      {
        path: "/about",
        element: <Navigate to="/founders" replace />,
      },
      {
        path: "/platform",
        element: <Navigate to="/" replace />,
      },
      {
        path: "/solutions",
        element: <Navigate to="/" replace />,
      },
      {
        path: "/enterprise",
        element: <Navigate to="/pricing" replace />,
      },
      {
        path: "/resources",
        element: <Suspense fallback={<PageLoader />}><ResourcesPage /></Suspense>,
      },
      {
        path: "/docs",
        element: <Suspense fallback={<PageLoader />}><ResourcesPage /></Suspense>,
      },
      {
        path: "/pricing",
        element: <Suspense fallback={<PageLoader />}><PricingPage /></Suspense>,
      },
      {
        path: "/product-tour",
        element: <Navigate to="/" replace />,
      },
      {
        path: "/book-demo",
        element: <Suspense fallback={<PageLoader />}><BookDemoPage /></Suspense>,
      },
      {
        path: "/trust",
        element: <Suspense fallback={<PageLoader />}><TrustCenterPage /></Suspense>,
      },
      {
        path: "/security",
        element: <Navigate to="/trust" replace />,
      },
      {
        path: "/terms",
        element: <Suspense fallback={<PageLoader />}><TermsPage /></Suspense>,
      },
      {
        path: "/privacy",
        element: <Suspense fallback={<PageLoader />}><PrivacyPage /></Suspense>,
      },
    ]
  },
  {
    path: "/all",
    element: <Navigate to="/workspace" replace />,
  },
  {
    path: "/features",
    element: <Navigate to="/workspace" replace />,
  },
  {
    path: "/login",
    element: <Suspense fallback={<PageLoader />}><Login /></Suspense>,
  },
  {
    path: "/register",
    element: <Suspense fallback={<PageLoader />}><Register /></Suspense>,
  },
  {
    path: "/invite",
    element: <Suspense fallback={<PageLoader />}><AcceptInvite /></Suspense>,
  },
  {
    path: "/invite/accept",
    element: <Suspense fallback={<PageLoader />}><AcceptInvite /></Suspense>,
  },
  {
    path: "/accept-invite",
    element: <Suspense fallback={<PageLoader />}><AcceptInvite /></Suspense>,
  },
  {
    path: "/forgot-password",
    element: <Suspense fallback={<PageLoader />}><ForgotPassword /></Suspense>,
  },
  {
    path: "/reset-password",
    element: <Suspense fallback={<PageLoader />}><ResetPassword /></Suspense>,
  },
  {
    path: "/auth/callback",
    element: <Suspense fallback={<PageLoader />}><SsoCallback /></Suspense>,
  },
  {
    path: "/workspace",
    element: <ProtectedRoute><Suspense fallback={<PageLoader />}><WorkspaceLayout /></Suspense></ProtectedRoute>,
    errorElement: <Suspense fallback={<PageLoader />}><NotFound /></Suspense>,
    children: [
      {
        path: "",
        element: <Suspense fallback={<PageLoader />}><WorkspaceDashboard /></Suspense>,
      },
      {
        path: "projects",
        element: <Suspense fallback={<PageLoader />}><WorkspaceProjects /></Suspense>,
      },
      {
        path: "projects/:id",
        element: <Suspense fallback={<PageLoader />}><WorkspaceProjectDetail /></Suspense>,
      },
      {
        path: "data-studio",
        element: <Suspense fallback={<PageLoader />}><WorkspaceDatasets /></Suspense>,
      },
      {
        path: "datasets",
        element: <Suspense fallback={<PageLoader />}><WorkspaceDatasets /></Suspense>,
      },
      {
        path: "datasets/:id",
        element: <Suspense fallback={<PageLoader />}><WorkspaceDatasetDetail /></Suspense>,
      },
      {
        path: "ai",
        element: <Suspense fallback={<PageLoader />}><AIAnalyst /></Suspense>,
      },
      {
        path: "ai-analyst",
        element: <Suspense fallback={<PageLoader />}><AIAnalyst /></Suspense>,
      },
      {
        path: "ai/chat",
        element: <Suspense fallback={<PageLoader />}><AIChat /></Suspense>,
      },
      {
        path: "predictions",
        element: <Suspense fallback={<PageLoader />}><Predictions /></Suspense>,
      },
      {
        path: "forecasting",
        element: <Suspense fallback={<PageLoader />}><Forecasting /></Suspense>,
      },
      {
        path: "reports",
        element: <Suspense fallback={<PageLoader />}><ExecutiveReports /></Suspense>,
      },
      {
        path: "notebooks",
        element: <Suspense fallback={<PageLoader />}><Notebooks /></Suspense>,
      },
      {
        path: "dashboards",
        element: <Suspense fallback={<PageLoader />}><DashboardsBuilder /></Suspense>,
      },
      {
        path: "bi-studio",
        element: <Suspense fallback={<PageLoader />}><DashboardsBuilder /></Suspense>,
      },
      {
        path: "organization",
        element: <Suspense fallback={<PageLoader />}><WorkspaceOrganization /></Suspense>,
      },
      {
        path: "settings",
        element: <Suspense fallback={<PageLoader />}><WorkspaceSettings /></Suspense>,
      },
      {
        path: "*",
        element: <Suspense fallback={<PageLoader />}><NotFound /></Suspense>,
      }
    ]
  },
  {
    path: "/admin",
    element: <ProtectedRoute><Suspense fallback={<PageLoader />}><AdminLayout /></Suspense></ProtectedRoute>,
    errorElement: <Suspense fallback={<PageLoader />}><NotFound /></Suspense>,
    children: [
      {
        path: "",
        element: <Suspense fallback={<PageLoader />}><AdminDashboard /></Suspense>,
      },
      {
        path: "users",
        element: <Suspense fallback={<PageLoader />}><AdminUsers /></Suspense>,
      },
      {
        path: "requests",
        element: <Suspense fallback={<PageLoader />}><AdminPlans /></Suspense>,
      },
      {
        path: "system",
        element: <Suspense fallback={<PageLoader />}><AdminSystem /></Suspense>,
      },
      {
        path: "infrastructure",
        element: <Navigate to="/admin/system" replace />,
      },
      {
        path: "security",
        element: <Navigate to="/admin/audit-logs" replace />,
      },
      {
        path: "datasets",
        element: <Suspense fallback={<PageLoader />}><AdminDatasets /></Suspense>,
      },
      {
        path: "projects",
        element: <Suspense fallback={<PageLoader />}><AdminProjects /></Suspense>,
      },
      {
        path: "roles",
        element: <Suspense fallback={<PageLoader />}><AdminRoles /></Suspense>,
      },
      {
        path: "audit-logs",
        element: <Suspense fallback={<PageLoader />}><AdminAuditLogs /></Suspense>,
      },
      {
        path: "errors",
        element: <Navigate to="/admin/system" replace />,
      },
      {
        path: "emails",
        element: <Navigate to="/admin/system" replace />,
      },
      {
        path: "*",
        element: <Suspense fallback={<PageLoader />}><NotFound /></Suspense>,
      }
    ]
  },
  {
    path: "*",
    element: <Suspense fallback={<PageLoader />}><NotFound /></Suspense>,
  }
  ] // end of RootLayout children
  }
]);

import { HelmetProvider } from "react-helmet-async";

function ThemedToaster() {
  const { resolvedTheme } = useTheme();
  return <Toaster position="top-right" theme={resolvedTheme} />;
}

export default function App() {
  
  useEffect(() => {
    useAuthStore.getState().initialize();
    
    // Smoothly remove the initial static loader once React is hydrated
    const loader = document.getElementById('initial-loader');
    if (loader) {
      setTimeout(() => {
        loader.style.opacity = '0';
        loader.style.transition = 'opacity 0.4s cubic-bezier(0.22, 1, 0.36, 1)';
        setTimeout(() => loader.remove(), 400);
      }, 100); // Tiny delay to ensure CSS applies
    }
  }, []);


  return (
    <ErrorBoundary>
      <HelmetProvider>
        <QueryClientProvider client={queryClient}>
          <ThemeProvider defaultTheme="dark" storageKey="vivexa-ui-theme">
            <AnimatePresence mode="wait">
              <motion.div
                key="app-router-wrapper"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                className="w-full h-full"
              >
                <RouterProvider router={router} />
              </motion.div>
            </AnimatePresence>
            <ThemedToaster />
          </ThemeProvider>
        </QueryClientProvider>
      </HelmetProvider>
    </ErrorBoundary>
  );
}


