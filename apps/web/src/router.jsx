import React, { Suspense } from "react";
import { createBrowserRouter } from "react-router-dom";
import { Skeleton } from "@/components/ui/skeleton";
import { RouteSeo } from "@/components/seo/RouteSeo";
import { AppShell } from "@/components/layout/app-shell";
import { useAuth } from "@/lib/auth";
import DashboardLayout from "@/layouts/DashboardLayout";
import AuthLayout from "@/layouts/AuthLayout";
import NotFoundPage from "@/pages/not-found";
import RouteError from "@/pages/route-error";

// ---------------------------------------------------------------------------
// Page-level lazy imports
// ---------------------------------------------------------------------------
const ChatCanvas         = React.lazy(() => import("@/pages/dashboard/chat-canvas"));
const ChatbotsPage       = React.lazy(() => import("@/pages/dashboard/chatbots"));
const CreateChatbotWizard = React.lazy(() => import("@/pages/dashboard/chatbot-create-wizard"));
const ChatbotDetailPage  = React.lazy(() => import("@/pages/dashboard/chatbot-detail"));
const KnowledgeBasesPage = React.lazy(() => import("@/pages/dashboard/knowledge-bases"));
const McpPage            = React.lazy(() => import("@/pages/dashboard/mcp"));
const AppsPage           = React.lazy(() => import("@/pages/dashboard/apps"));
const ApiKeysPage        = React.lazy(() => import("@/pages/dashboard/api-keys"));
const UsagePage          = React.lazy(() => import("@/pages/dashboard/usage"));
const EvalsPage          = React.lazy(() => import("@/pages/dashboard/evals"));
const TeamPage           = React.lazy(() => import("@/pages/dashboard/team"));
const PublicBotPage      = React.lazy(() => import("@/pages/public/bot"));
const LandingPage        = React.lazy(() => import("@/pages/public/landing"));
const PrivacyPage        = React.lazy(() => import("@/pages/public/privacy"));
const TermsPage          = React.lazy(() => import("@/pages/public/terms"));
const LoginPage          = React.lazy(() => import("@/pages/auth/login"));
const RegisterPage       = React.lazy(() => import("@/pages/auth/register"));

// ---------------------------------------------------------------------------
// Suspense fallback skeleton
// ---------------------------------------------------------------------------
function PageSkeleton() {
  return (
    <div className="page-skeleton-container">
      <Skeleton height={28} width="40%" />
      <Skeleton height={14} width="70%" />
      <Skeleton height={14} width="55%" />
      <Skeleton height={14} width="60%" />
    </div>
  );
}

/** Wraps a lazy component in Suspense with the shared skeleton fallback and route SEO metadata. */
function lazy(Component, seoPath = "default") {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <RouteSeo path={seoPath} />
      <Component />
    </Suspense>
  );
}

/** Renders the immersive 3D landing page for visitors and the ChatCanvas workspace for signed-in users. */
function RootRoute() {
  const { isAuthenticated } = useAuth();

  if (isAuthenticated) {
    return (
      <AppShell fullBleed>
        {lazy(ChatCanvas)}
      </AppShell>
    );
  }

  return lazy(LandingPage, "/");
}

// ---------------------------------------------------------------------------
// Router definition
// ---------------------------------------------------------------------------
export const router = createBrowserRouter([
  // Root route: 3D Landing Page when signed out, full-bleed ChatCanvas when signed in
  {
    path: "/",
    element: <RootRoute />,
    errorElement: <RouteError />,
  },
  // Explicit public landing routes (accessible whether signed in or signed out)
  {
    path: "/landing",
    element: lazy(LandingPage, "/"),
    errorElement: <RouteError />,
  },
  {
    path: "/home",
    element: lazy(LandingPage, "/"),
    errorElement: <RouteError />,
  },

  // Public Shareable Chatbot & Legal Routes (no auth required)
  {
    path: "/bot/:publicId",
    element: lazy(PublicBotPage),
    errorElement: <RouteError />,
  },
  {
    path: "/privacy",
    element: lazy(PrivacyPage, "/privacy"),
    errorElement: <RouteError />,
  },
  {
    path: "/terms",
    element: lazy(TermsPage, "/terms"),
    errorElement: <RouteError />,
  },

  // Auth routes — redirect to "/" when already signed in
  {
    element: <AuthLayout />,
    errorElement: <RouteError />,
    children: [
      { path: "/login",    element: lazy(LoginPage, "/login") },
      { path: "/register", element: lazy(RegisterPage, "/register") },
    ],
  },

  // Dashboard routes — redirect to "/login" when signed out
  {
    element: <DashboardLayout />,
    errorElement: <RouteError />,
    children: [
      // Full-bleed chat canvas (no padding/inner-scroll wrapper)
      { path: "/chat",      element: lazy(ChatCanvas), handle: { fullBleed: true } },
      { path: "/assistant", element: lazy(ChatCanvas), handle: { fullBleed: true } },

      // Builder & tools
      { path: "/chatbots",         element: lazy(ChatbotsPage) },
      { path: "/chatbots/new",     element: lazy(CreateChatbotWizard) },
      { path: "/chatbots/:botId",  element: lazy(ChatbotDetailPage) },
      { path: "/knowledge-bases",  element: lazy(KnowledgeBasesPage) },
      { path: "/apps",             element: lazy(AppsPage) },
      { path: "/dashboard/apps",   element: lazy(AppsPage) },
      { path: "/mcp",              element: lazy(McpPage) },
      { path: "/dashboard/mcp",    element: lazy(McpPage) },
      { path: "/api-keys",         element: lazy(ApiKeysPage) },
      { path: "/team",             element: lazy(TeamPage) },
      { path: "/usage",            element: lazy(UsagePage) },
      { path: "/dashboard/usage",  element: lazy(UsagePage) },
      { path: "/evals",            element: lazy(EvalsPage) },

      // 404 — must be last
      { path: "*", element: <NotFoundPage /> },
    ],
  },
]);

