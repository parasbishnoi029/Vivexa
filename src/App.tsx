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

// Helper for resilient lazy imports
function lazyWithRetry<T extends React.ComponentType<any>>(factory: () => Promise<{ default: T }>) {
  return lazy(async () => {
    const pageHasAlreadyBeenReloaded = JSON.parse(
      window.sessionStorage.getItem('page_reloaded_for_chunk_error') || 'false'
    );

    try {
      const component = await factory();
      window.sessionStorage.setItem('page_reloaded_for_chunk_error', 'false');
      return component;
    } catch (error: any) {
      if (!pageHasAlreadyBeenReloaded) {
        window.sessionStorage.setItem('page_reloaded_for_chunk_error', 'true');
        window.location.reload();
        return new Promise<{ default: T }>(() => {});
      }
      throw error;
    }
  });
}

// Core layouts - Lazy loaded for code splitting
const WorkspaceLayout = lazyWithRetry(() => import("./layouts/WorkspaceLayout"));
const AdminLayout = lazyWithRetry(() => import("./layouts/AdminLayout"));
const PublicLayout = lazyWithRetry(() => import("./layouts/PublicLayout"));

// Lazy-loaded pages
const LandingPage = lazyWithRetry(() => import("./pages/Landing"));
const FoundersPage = lazyWithRetry(() => import("./pages/public/FoundersPage"));
const AboutPage = lazyWithRetry(() => import("./pages/public/AboutPage"));
const PlatformPage = lazyWithRetry(() => import("./pages/public/PlatformPage"));
const SolutionsPage = lazyWithRetry(() => import("./pages/public/SolutionsPage"));
const EnterprisePage = lazyWithRetry(() => import("./pages/public/EnterprisePage"));
const ResourcesPage = lazyWithRetry(() => import("./pages/public/ResourcesPage"));
const PricingPage = lazyWithRetry(() => import("./pages/public/PricingPage"));
const ProductTourPage = lazyWithRetry(() => import("./pages/public/ProductTourPage"));
const BookDemoPage = lazyWithRetry(() => import("./pages/public/BookDemoPage"));
const TermsPage = lazyWithRetry(() => import("./pages/public/TermsPage"));
const PrivacyPage = lazyWithRetry(() => import("./pages/public/PrivacyPage"));

const Login = lazyWithRetry(() => import("./pages/auth/Login"));
const Register = lazyWithRetry(() => import("./pages/auth/Register"));
const AcceptInvite = lazyWithRetry(() => import("./pages/auth/AcceptInvite"));
const ForgotPassword = lazyWithRetry(() => import("./pages/auth/ForgotPassword"));
const ResetPassword = lazyWithRetry(() => import("./pages/auth/ResetPassword"));
const WorkspaceDashboard = lazyWithRetry(() => import("./pages/workspace/Dashboard"));
const WorkspaceProjects = lazyWithRetry(() => import("./pages/workspace/Projects"));
const WorkspaceProjectDetail = lazyWithRetry(() => import("./pages/workspace/ProjectDetail"));
const WorkspaceSettings = lazyWithRetry(() => import("./pages/workspace/Settings"));
const AdminDashboard = lazyWithRetry(() => import("./pages/admin/Dashboard"));
const AdminUsers = lazyWithRetry(() => import("./pages/admin/Users"));
const AdminPlans = lazyWithRetry(() => import("./pages/admin/Plans"));
const AdminAuditLogs = lazyWithRetry(() => import("./pages/admin/AuditLogs"));
const AdminSystem = lazyWithRetry(() => import("./pages/admin/System"));
const AdminDatasets = lazyWithRetry(() => import("./pages/admin/Datasets"));
const AdminProjects = lazyWithRetry(() => import("./pages/admin/Projects"));
const AdminRoles = lazyWithRetry(() => import("./pages/admin/Roles"));
const AdminDiagnosticsConsole = lazyWithRetry(() => import("./pages/admin/DiagnosticsConsole"));
const AdminEmails = lazyWithRetry(() => import("./pages/admin/EmailDashboard"));

const WorkspaceDatasets = lazyWithRetry(() => import("./pages/workspace/Datasets"));
const AdminInfrastructure = lazyWithRetry(() => import("./pages/admin/Infrastructure"));
const AdminSecurityLogs = lazyWithRetry(() => import("./pages/admin/SecurityLogs"));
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
        element: <Suspense fallback={<PageLoader />}><AboutPage /></Suspense>,
      },
      {
        path: "/platform",
        element: <Suspense fallback={<PageLoader />}><PlatformPage /></Suspense>,
      },
      {
        path: "/solutions",
        element: <Suspense fallback={<PageLoader />}><SolutionsPage /></Suspense>,
      },
      {
        path: "/enterprise",
        element: <Suspense fallback={<PageLoader />}><EnterprisePage /></Suspense>,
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
        element: <Suspense fallback={<PageLoader />}><ProductTourPage /></Suspense>,
      },
      {
        path: "/book-demo",
        element: <Suspense fallback={<PageLoader />}><BookDemoPage /></Suspense>,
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
    path: "/forgot-password",
    element: <Suspense fallback={<PageLoader />}><ForgotPassword /></Suspense>,
  },
  {
    path: "/reset-password",
    element: <Suspense fallback={<PageLoader />}><ResetPassword /></Suspense>,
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
        element: <Suspense fallback={<PageLoader />}><AdminInfrastructure /></Suspense>,
      },
      {
        path: "security",
        element: <Suspense fallback={<PageLoader />}><AdminSecurityLogs /></Suspense>,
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
        element: <Suspense fallback={<PageLoader />}><AdminDiagnosticsConsole /></Suspense>,
      },
      {
        path: "emails",
        element: <Suspense fallback={<PageLoader />}><AdminEmails /></Suspense>,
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


