import { useState, useEffect, useCallback } from "react";
import { motion, AnimatePresence } from "motion/react";
import { 
  Sparkles, ArrowRight, ArrowLeft, X, CheckCircle2, Compass, 
  Database, Bot, LineChart, Command, Layers, ChevronRight,
  ShieldCheck, Zap, Play, HelpCircle, ExternalLink, RefreshCw
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";

export interface TourStep {
  id: string;
  title: string;
  badge: string;
  subtitle: string;
  description: string;
  icon: any;
  targetRoute: string;
  actionLabel: string;
  highlights: string[];
  tips: string;
}

const TOUR_STEPS: TourStep[] = [
  {
    id: "step-dashboard",
    title: "Executive Intelligence & Insights of the Day",
    badge: "STEP 1 OF 5",
    subtitle: "Real-time Telemetry & Autonomous Anomaly Detection",
    description: "Welcome to Vivexa! Your dashboard aggregates live data pipeline metrics, tenant storage, automated Data Quality Indexing (DQI), and the proactive 'Insights of the Day' anomaly sentinel.",
    icon: Sparkles,
    targetRoute: "/workspace",
    actionLabel: "Explore Dashboard",
    highlights: [
      "Live throughput, query latency & DQI health monitors",
      "AI-driven 'Insights of the Day' summarizing recent activity and anomalies",
      "One-click workspace health diagnostics and telemetry CSV exports"
    ],
    tips: "Pro-tip: Check the 'Insights of the Day' card every morning for automated anomaly triage."
  },
  {
    id: "step-datasets",
    title: "Datasets & Automated Profiling",
    badge: "STEP 2 OF 5",
    subtitle: "Python Statistical Profiling & Cleaning Studio",
    description: "Upload CSV or Excel datasets with automated schema profiling, missing-value imputation, outlier detection, and multi-pass statistical validation.",
    icon: Database,
    targetRoute: "/workspace/datasets",
    actionLabel: "View Datasets",
    highlights: [
      "Deterministic Python & NumPy distribution profiling",
      "One-click automated data cleaning studio with outlier handling",
      "Multi-pass statistical validation and confidence bounds"
    ],
    tips: "Drag and drop any CSV or Excel file into the Datasets tab for instant profiling."
  },
  {
    id: "step-ai-analyst",
    title: "AI Analyst & Vulnerability Probing",
    badge: "STEP 3 OF 5",
    subtitle: "Evidence-Grounded Statistical Assistant",
    description: "Ask analytical questions in natural language. Vivexa grounds insights in computed dataset statistics and lets you probe hypotheses across multiple LLM critics.",
    icon: Bot,
    targetRoute: "/workspace/ai",
    actionLabel: "Try AI Analyst",
    highlights: [
      "Natural language queries grounded in computed dataset profiles",
      "Multi-LLM adversarial vulnerability & confounder probing",
      "Inspectable statistical evidence and confidence intervals"
    ],
    tips: "Try asking: 'What are the strongest correlations and variance drivers in this dataset?'"
  },
  {
    id: "step-predictions",
    title: "Forecasting & Python ML Modeling",
    badge: "STEP 4 OF 5",
    subtitle: "Time-Series Trajectories & Supervised Models",
    description: "Run Python-powered Holt-Winters, Fourier harmonic, and regression forecasts with accuracy metrics (MAE, RMSE, MAPE) and interactive ML notebooks.",
    icon: LineChart,
    targetRoute: "/workspace/forecasting",
    actionLabel: "Explore Forecasting",
    highlights: [
      "Multi-model time-series forecasting with 95% confidence bounds",
      "Real Python scientific calculation backend & Pyodide WASM execution",
      "Interactive Notebooks and exportable PDF/PPT executive reports"
    ],
    tips: "Compare multiple forecasting algorithms side-by-side to evaluate out-of-sample error."
  },
  {
    id: "step-command-palette",
    title: "Command Palette & Python Notebooks",
    badge: "STEP 5 OF 5",
    subtitle: "Instant ⌘K Navigation & Interactive Sandbox",
    description: "Navigate everywhere using the global Command Palette (Cmd/Ctrl + K) and run reproducible Python & SQL cells directly in the browser.",
    icon: Command,
    targetRoute: "/workspace/notebooks",
    actionLabel: "Open Notebooks",
    highlights: [
      "Press Cmd+K / Ctrl+K anywhere to jump between projects, datasets, and tools",
      "In-browser WebAssembly Python execution with NumPy, Pandas, and SciPy",
      "Clean, modular workspace focused on real analytical workflows"
    ],
    tips: "Press ⌘K or Ctrl+K anytime to quickly search projects, datasets, or actions."
  }
];

export function ProductTour() {
  const navigate = useNavigate();
  const [isOpen, setIsOpen] = useState(false);
  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const [hasPromptedNewUser, setHasPromptedNewUser] = useState(false);
  const [showWelcomeBanner, setShowWelcomeBanner] = useState(false);

  // Check if tour was ever completed
  useEffect(() => {
    const isCompleted = localStorage.getItem("vivexa_product_tour_completed");
    const dismissed = sessionStorage.getItem("vivexa_product_tour_prompt_dismissed");
    
    if (!isCompleted && !dismissed) {
      // Show gentle welcome prompt for new users after 2 seconds
      const timer = setTimeout(() => {
        setShowWelcomeBanner(true);
        setHasPromptedNewUser(true);
      }, 1500);
      return () => clearTimeout(timer);
    }
  }, []);

  // Listen for global custom event to trigger tour anytime
  useEffect(() => {
    const handleStartTour = (e?: any) => {
      const stepIdx = e?.detail?.stepIndex ?? 0;
      setCurrentStepIndex(stepIdx);
      setShowWelcomeBanner(false);
      setIsOpen(true);
    };

    window.addEventListener("vivexa_start_tour", handleStartTour);
    return () => window.removeEventListener("vivexa_start_tour", handleStartTour);
  }, []);

  const handleStartTour = (stepIndex = 0) => {
    setCurrentStepIndex(stepIndex);
    setShowWelcomeBanner(false);
    setIsOpen(true);
    const step = TOUR_STEPS[stepIndex];
    if (step && window.location.pathname !== step.targetRoute) {
      navigate(step.targetRoute);
    }
  };

  const handleNext = () => {
    if (currentStepIndex < TOUR_STEPS.length - 1) {
      const nextIdx = currentStepIndex + 1;
      setCurrentStepIndex(nextIdx);
      const nextStep = TOUR_STEPS[nextIdx];
      if (nextStep && window.location.pathname !== nextStep.targetRoute) {
        navigate(nextStep.targetRoute);
      }
    } else {
      handleComplete();
    }
  };

  const handlePrevious = () => {
    if (currentStepIndex > 0) {
      const prevIdx = currentStepIndex - 1;
      setCurrentStepIndex(prevIdx);
      const prevStep = TOUR_STEPS[prevIdx];
      if (prevStep && window.location.pathname !== prevStep.targetRoute) {
        navigate(prevStep.targetRoute);
      }
    }
  };

  const handleJumpToStep = (idx: number) => {
    setCurrentStepIndex(idx);
    const step = TOUR_STEPS[idx];
    if (step && window.location.pathname !== step.targetRoute) {
      navigate(step.targetRoute);
    }
  };

  const handleClose = () => {
    setIsOpen(false);
    sessionStorage.setItem("vivexa_product_tour_prompt_dismissed", "true");
  };

  const handleComplete = () => {
    setIsOpen(false);
    localStorage.setItem("vivexa_product_tour_completed", "true");
    toast.success("Tour complete! You're ready to unlock the full power of Vivexa AI.", {
      icon: <Sparkles className="h-4 w-4 text-zinc-200" />
    });
    // Ensure the user lands on a valid workspace route after completing the tour
    if (!window.location.pathname.startsWith("/workspace")) {
      navigate("/workspace");
    }
  };

  const currentStep = TOUR_STEPS[currentStepIndex];
  const IconComponent = currentStep?.icon || Sparkles;

  // Keyboard navigation inside tour
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") {
        e.preventDefault();
        handleNext();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        handlePrevious();
      } else if (e.key === "Escape") {
        e.preventDefault();
        handleClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, currentStepIndex]);

  return (
    <>
      {/* Welcome Notification Banner for First-Time Users */}
      <AnimatePresence>
        {showWelcomeBanner && !isOpen && (
          <motion.div
            initial={{ opacity: 0, y: 50, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 30, scale: 0.95 }}
            transition={{ type: "spring", stiffness: 400, damping: 25 }}
            className="fixed bottom-6 right-6 z-50 max-w-md w-full p-5 rounded-2xl bg-[#111114] border border-zinc-700 shadow-2xl backdrop-blur-xl text-zinc-50"
          >
            <div className="flex items-start gap-4">
              <div className="h-10 w-10 rounded-xl bg-zinc-800/80 border border-zinc-700 flex items-center justify-center text-zinc-200 shrink-0">
                <Compass className="h-5 w-5 animate-pulse" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <h4 className="text-sm font-bold text-zinc-50">Welcome to Vivexa AI!</h4>
                  <span className="text-[9px] font-mono font-bold bg-zinc-800/80 text-zinc-200 px-1.5 py-0.5 rounded border border-zinc-700">
                    60s TOUR
                  </span>
                </div>
                <p className="text-xs text-zinc-300 mt-1 leading-relaxed">
                  Take a quick guided walkthrough to discover autonomous AI analysis, Lakehouse querying, and daily anomaly intelligence.
                </p>
                <div className="flex items-center gap-2 mt-4">
                  <Button
                    onClick={() => handleStartTour(0)}
                    size="sm"
                    className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 font-bold text-xs h-8 px-3.5 shadow-md"
                  >
                    Start Guided Tour <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                  </Button>
                  <Button
                    onClick={() => {
                      setShowWelcomeBanner(false);
                      sessionStorage.setItem("vivexa_product_tour_prompt_dismissed", "true");
                    }}
                    variant="ghost"
                    size="sm"
                    className="text-zinc-400 hover:text-zinc-50 text-xs h-8 px-2.5"
                  >
                    Maybe Later
                  </Button>
                </div>
              </div>
              <button
                onClick={() => {
                  setShowWelcomeBanner(false);
                  sessionStorage.setItem("vivexa_product_tour_prompt_dismissed", "true");
                }}
                className="text-zinc-500 hover:text-zinc-300 p-1"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Guided Tour Modal / Overlay */}
      <AnimatePresence>
        {isOpen && currentStep && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-[#09090b]/80 backdrop-blur-md">
            {/* Spotlight Accent Ring in Background */}
            <div className="absolute inset-0 pointer-events-none overflow-hidden flex items-center justify-center">
              <div className="w-[600px] h-[600px] bg-[#111114] rounded-full blur-3xl opacity-70 animate-pulse" />
            </div>

            <motion.div
              key={currentStep.id}
              initial={{ opacity: 0, scale: 0.94, y: 15 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 15 }}
              transition={{ duration: 0.22, ease: "easeOut" }}
              className="relative w-full max-w-2xl bg-[#111114] border border-zinc-700/80 rounded-3xl p-6 sm:p-8 shadow-2xl text-zinc-50 overflow-hidden"
            >
              {/* Top Bar: Step indicator & Close button */}
              <div className="flex items-center justify-between pb-4 border-b border-zinc-800/80">
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-mono font-bold bg-zinc-900 text-zinc-200 border border-zinc-700 px-2.5 py-1 rounded-full uppercase tracking-wider">
                    {currentStep.badge}
                  </span>
                  <span className="text-xs font-mono text-zinc-400">
                    Vivexa Guided Tour
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    onClick={handleComplete}
                    className="text-xs text-zinc-400 hover:text-zinc-50 font-mono hover:underline"
                  >
                    Skip Tour
                  </button>
                  <button
                    onClick={handleClose}
                    className="p-1 rounded-lg text-zinc-400 hover:text-zinc-50 hover:bg-zinc-800 transition-colors"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
              </div>

              {/* Step Hero Section */}
              <div className="py-6 space-y-5">
                <div className="flex items-start gap-4">
                  <div className="h-14 w-14 rounded-2xl bg-[#111114] border border-zinc-700 flex items-center justify-center text-zinc-200 shadow-xl shrink-0">
                    <IconComponent className="h-7 w-7" />
                  </div>
                  <div className="space-y-1 min-w-0">
                    <h3 className="text-xl sm:text-2xl font-black text-zinc-50 tracking-tight">
                      {currentStep.title}
                    </h3>
                    <p className="text-xs font-semibold text-zinc-200 font-mono">
                      {currentStep.subtitle}
                    </p>
                  </div>
                </div>

                <p className="text-sm text-zinc-300 leading-relaxed">
                  {currentStep.description}
                </p>

                {/* Key Capabilities Checklist */}
                <div className="p-4 rounded-2xl bg-[#09090b]/60 border border-zinc-800/80 space-y-2.5">
                  <div className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider font-mono flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-zinc-200" /> Key Superpowers
                  </div>
                  <div className="space-y-2">
                    {currentStep.highlights.map((h, i) => (
                      <div key={i} className="flex items-start gap-2.5 text-xs text-zinc-200">
                        <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                        <span>{h}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Pro-Tip Box */}
                <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-zinc-900 border border-zinc-700 text-xs text-zinc-200">
                  <Zap className="h-4 w-4 text-amber-400 shrink-0" />
                  <span className="text-[11px]">{currentStep.tips}</span>
                </div>
              </div>

              {/* Step Navigation Dots & Action Buttons */}
              <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-4 border-t border-zinc-800/80">
                {/* Step Dots */}
                <div className="flex items-center gap-2">
                  {TOUR_STEPS.map((step, idx) => (
                    <button
                      key={step.id}
                      onClick={() => handleJumpToStep(idx)}
                      className={`h-2.5 rounded-full transition-all ${
                        idx === currentStepIndex
                          ? "w-8 bg-zinc-100 text-zinc-950 shadow-sm"
                          : "w-2.5 bg-zinc-700 hover:bg-slate-600"
                      }`}
                      title={step.title}
                    />
                  ))}
                  <span className="text-[11px] font-mono text-zinc-500 ml-2">
                    {currentStepIndex + 1}/{TOUR_STEPS.length}
                  </span>
                </div>

                {/* Navigation Controls */}
                <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                  {currentStepIndex > 0 && (
                    <Button
                      onClick={handlePrevious}
                      variant="outline"
                      size="sm"
                      className="bg-[#111114] border-zinc-700 text-zinc-300 hover:text-zinc-50 text-xs h-9"
                    >
                      <ArrowLeft className="mr-1.5 h-3.5 w-3.5" /> Previous
                    </Button>
                  )}

                  <Button
                    onClick={handleNext}
                    size="sm"
                    className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 font-bold text-xs h-9 px-5 shadow-lg"
                  >
                    {currentStepIndex === TOUR_STEPS.length - 1 ? (
                      <>
                        <CheckCircle2 className="mr-1.5 h-4 w-4 text-emerald-300" /> Complete Tour
                      </>
                    ) : (
                      <>
                        Next Step <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                      </>
                    )}
                  </Button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
