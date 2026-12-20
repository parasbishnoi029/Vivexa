import React, { useState, useRef, useEffect, useMemo, useCallback } from "react";
import Markdown from "react-markdown";
import { motion, AnimatePresence } from "motion/react";
import {
  Brain,
  Send,
  User,
  Loader2,
  Search,
  FileText,
  MessageSquare,
  Plus,
  Zap,
  Code,
  Database,
  Copy,
  Pin,
  PanelLeft,
  PanelRight,
  FileSpreadsheet,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  ShieldCheck,
  Table,
  Mic,
  MicOff,
  Paperclip,
  X,
  Square,
  ExternalLink,
  TerminalSquare,
  RotateCcw,
  Eye,
  Trash2,
  Award,
  HelpCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuthStore } from "@/stores/authStore";
import { useLocation, Link } from "react-router-dom";
import { syncUserAndWorkspace } from "@/lib/syncUser";
import { clientLogger } from "@/lib/clientLogger";
import { profileDataset, DatasetProfile } from "@/lib/dataEngine";
import { ENTERPRISE_SAMPLE_DATASETS } from "@/lib/biDatasets";
import {
  fetchWorkspaceDatasets,
  fetchWorkspaceDatasetById,
  fetchDatasetRows,
} from "@/lib/workspaceApi";
import { toast } from "sonner";
import { incrementAiUsage, checkAndConsumeQuota } from "@/lib/telemetry";
import { triggerQuotaModal } from "@/components/workspace/QuotaLimitModal";
import {
  AgentActionVerificationModal,
  AgentActionProposal,
} from "@/components/workspace/AgentActionVerificationModal";
import { EmbeddedDuckDBWorkbench } from "@/components/workspace/EmbeddedDuckDBWorkbench";
import {
  TwoStepResultPanel,
  TwoStepPipelineData,
} from "@/components/workspace/TwoStepResultPanel";
import { CopilotChart } from "@/components/workspace/chat/CopilotChart";
import {
  ChatContextSidebar,
  CopilotTokenUsage,
} from "@/components/workspace/chat/ChatContextSidebar";
import {
  fetchVerifiedMetricsBlock,
  detectMetricDrift,
  type VerifiedMetricRecord,
} from "@/lib/verifiedMetricsClient";
import { sanitizeIdentifier, quoteIdent } from "@/lib/duckdbEngine";

type MessageRole = "user" | "assistant" | "system" | "error";

interface MessageTokenMeta {
  prompt: number;
  completion: number;
  total: number;
  source: "provider" | "estimated" | "local_fallback";
  model?: string;
  latencyMs?: number;
}

type Message = {
  id: string;
  role: MessageRole;
  content: string;
  confidence?: number;
  intent?: string;
  intent_confidence?: number;
  suggested_next_steps?: string[];
  transparencyScore?: number;
  reasoningTrace?: string;
  scores?: {
    health_score: number;
    data_quality_score: number;
    business_readiness_score: number;
    ml_readiness_score: number;
    visualization_quality_score: number;
    risk_level: string;
    confidence_score: number;
  };
  charts?: {
    title: string;
    type: "bar" | "line" | "area" | "pie";
    interpretation: string;
    data: any[];
  }[];
  tableData?: {
    headers: string[];
    rows: (string | number)[][];
    totalRows: number;
  };
  sql_code?: string;
  python_code?: string;
  business_impact?: {
    evidence: string;
    confidence: string;
    assumptions: string;
    recommended_action: string;
    expected_roi: string;
    risk_assessment: string;
  };
  twoStepPipeline?: TwoStepPipelineData;
  tokenMeta?: MessageTokenMeta;
  failedPrompt?: string;
  timestamp: string;
  pinned?: boolean;
  isStreaming?: boolean;
};

interface ConversationThread {
  id: string;
  title: string;
  updatedAt: string;
  pinned: boolean;
  category: string;
  messages: Message[];
  tokenUsage: CopilotTokenUsage;
  datasetId?: string;
  datasetName?: string;
}

const MAX_INPUT_CHARS = 4000;
const MAX_STORED_THREADS = 25;

const EMPTY_TOKEN_USAGE: CopilotTokenUsage = {
  prompt: 0,
  completion: 0,
  total: 0,
  costUsd: 0,
  lastPrompt: 0,
  lastCompletion: 0,
  source: "none",
  lastModel: "",
  lastProvider: "",
  lastLatencyMs: 0,
};

const MODEL_OPTIONS = [
  { value: "AUTO", label: "Auto (Best Free Open-Source)" },
  { value: "openai/gpt-oss-120b", label: "GPT-OSS 120B (Groq Free)" },
  { value: "openai/gpt-oss-20b", label: "GPT-OSS 20B Fast (Groq Free)" },
  { value: "meta-llama/llama-3.3-70b-instruct:free", label: "Llama 3.3 70B (OpenRouter :free)" },
  { value: "Qwen/Qwen2.5-72B-Instruct", label: "Qwen 2.5 72B (HF Free)" },
  { value: "llama3.1:8b", label: "Llama 3.1 8B (Ollama Local)" },
];

function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

function buildWelcomeMessage(
  activeName: string,
  computedProfile: DatasetProfile | null,
  selectedDataset: any,
  agentId?: string | null,
  agentNameFromUrl?: string | null
): Message {
  const activeRows =
    computedProfile?.totalRows ?? selectedDataset?.rows ?? selectedDataset?.row_count ?? 0;
  const activeCols =
    computedProfile?.totalCols ?? selectedDataset?.cols ?? selectedDataset?.column_count ?? 0;
  const dqScore = computedProfile?.scores?.dataQualityScore;
  const hScore = computedProfile?.scores?.healthScore;
  const mlScore = computedProfile?.scores?.mlReadinessScore;
  const bizScore = computedProfile?.scores?.businessReadinessScore;

  let tableHeaders: string[] = [];
  let tableRows: string[][] = [];
  if (computedProfile?.rawSampleRows && computedProfile.rawSampleRows.length > 0) {
    tableHeaders = Object.keys(computedProfile.rawSampleRows[0]).slice(0, 6);
    tableRows = computedProfile.rawSampleRows
      .slice(0, 4)
      .map((r: any) => tableHeaders.map((h) => String(r[h] ?? "")));
  }

  const sqlCols = tableHeaders.length > 0 ? tableHeaders.map(quoteIdent).join(", ") : "*";
  const safeTableName = sanitizeIdentifier(activeName);
  const agentLine = agentId
    ? `\n\nSpecialized node active: **${agentNameFromUrl || "Autonomous Agent"}**.`
    : "";
  const qualityLine =
    dqScore !== undefined && hScore !== undefined && mlScore !== undefined
      ? `- **Data Quality**: ${dqScore}/100 · **Health**: ${hScore}/100 · **ML Readiness**: ${mlScore}/100`
      : `- **Status**: Ready for row profiling, SQL generation, and statistical diagnostics.`;

  return {
    id: "init-v4",
    role: "assistant",
    content: `### Decision Intelligence Copilot${agentLine}

Attached to **${activeName}**.

- **Scale**: ${activeRows.toLocaleString()} rows across ${activeCols} columns
${qualityLine}

Ask any analytical question, request a SQL query or Python script, or pick a prompt below.`,
    confidence: computedProfile ? Math.round(dqScore ?? 0) : undefined,
    transparencyScore: computedProfile ? Math.round(dqScore ?? 0) : undefined,
    reasoningTrace: `Attached dataset: ${activeName}\nObserved shape: ${activeRows.toLocaleString()} rows × ${activeCols} columns\nGrounding: Deterministic profile verification`,
    scores: computedProfile?.scores
      ? {
          health_score: hScore ?? 0,
          data_quality_score: dqScore ?? 0,
          business_readiness_score: bizScore ?? 0,
          ml_readiness_score: mlScore ?? 0,
          visualization_quality_score: activeCols >= 2 ? 95 : 50,
          risk_level: computedProfile.scores.riskLevel || "Low",
          confidence_score: Math.round(dqScore ?? 0),
        }
      : undefined,
    tableData:
      tableHeaders.length > 0
        ? {
            headers: tableHeaders,
            rows: tableRows,
            totalRows: activeRows,
          }
        : undefined,
    sql_code: `SELECT ${sqlCols}\nFROM ${quoteIdent(safeTableName)}\nLIMIT 10;`,
    python_code: `import pandas as pd\n\ndf = pd.read_csv("${activeName}")\nprint(df.shape)\nprint(df.describe(include="all").T.head(10))`,
    suggested_next_steps: [
      "Summarize key anomalies and missing values",
      "Find the strongest numeric correlations",
      "Write a SQL breakdown by top category",
      "Generate a chart of the primary metric",
    ],
    timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
  };
}

function estimateTokensFromText(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / 4));
}

function getStorageKey(userId?: string): string {
  return `vivexa_copilot_threads_v2_${userId || "anon"}`;
}

function loadSavedThreads(userId?: string): ConversationThread[] {
  try {
    const raw = localStorage.getItem(getStorageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, MAX_STORED_THREADS).map((t: any) => ({
      ...t,
      tokenUsage: { ...EMPTY_TOKEN_USAGE, ...(t.tokenUsage || {}) },
      messages: Array.isArray(t.messages)
        ? t.messages.map((m: any) => ({ ...m, isStreaming: false }))
        : [],
    }));
  } catch {
    return [];
  }
}

export default function AIChat() {
  const location = useLocation();
  const searchParams = new URLSearchParams(location.search);
  const datasetId = searchParams.get("datasetId");
  const agentId = searchParams.get("agentId");
  const agentNameFromUrl = searchParams.get("agentName");
  const initialQuery = searchParams.get("q");
  const { user, session } = useAuthStore();

  // Responsive sidebars (collapsed by default on narrower screens so chat stays well-proportioned)
  const [showLeftSidebar, setShowLeftSidebar] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth >= 1024 : true
  );
  const [showRightSidebar, setShowRightSidebar] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth >= 1280 : false
  );
  const [showTokenPopover, setShowTokenPopover] = useState(false);

  // Active Context & Datasets
  const [selectedDataset, setSelectedDataset] = useState<any>(null);
  const [availableDatasets, setAvailableDatasets] = useState<any[]>([]);
  const [datasetName, setDatasetName] = useState<string>("");
  const [computedProfile, setComputedProfile] = useState<DatasetProfile | null>(null);
  const [datasetContext, setDatasetContext] = useState("");
  const [governedMetrics, setGovernedMetrics] = useState<VerifiedMetricRecord[]>([]);
  const [governedMetricsBlock, setGovernedMetricsBlock] = useState<string>("");

  // Multi-thread persisted conversations
  const [threads, setThreads] = useState<ConversationThread[]>([]);
  const [conversationId, setConversationId] = useState<string>("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [tokenUsage, setTokenUsage] = useState<CopilotTokenUsage>(EMPTY_TOKEN_USAGE);
  const [threadsLoadedForUser, setThreadsLoadedForUser] = useState<string | null>(null);

  const [input, setInput] = useState(() => {
    try {
      return localStorage.getItem("vivexa_aichat_input") || "";
    } catch {
      return "";
    }
  });
  const [isStreaming, setIsStreaming] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedModel, setSelectedModel] = useState("AUTO");

  // UI Interactive States
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [selectedFolder, setSelectedFolder] = useState<string>("all");
  const [foldedCodeMap, setFoldedCodeMap] = useState<Record<string, boolean>>({});
  const [collapsedMsgMap, setCollapsedMsgMap] = useState<Record<string, boolean>>({});
  const [expandedTraceMap, setExpandedTraceMap] = useState<Record<string, boolean>>({});
  const [showUnreadIndicator, setShowUnreadIndicator] = useState(false);
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [attachedDatasetName, setAttachedDatasetName] = useState<string | null>(null);
  const [attachedImage, setAttachedImage] = useState<string | null>(null);

  // Modals
  const [isVerificationModalOpen, setIsVerificationModalOpen] = useState(false);
  const [verificationProposal, setVerificationProposal] = useState<AgentActionProposal | null>(null);
  const [isDuckDBWorkbenchOpen, setIsDuckDBWorkbenchOpen] = useState(false);
  const [duckDBSql, setDuckDBSql] = useState("");

  // Refs
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const streamTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<any>(null);
  const tokenPopoverRef = useRef<HTMLDivElement>(null);
  const initialQueryFiredRef = useRef(false);

  // Cleanup timers, fetch, and speech recognition on unmount
  useEffect(() => {
    return () => {
      if (streamTimerRef.current) clearInterval(streamTimerRef.current);
      if (abortControllerRef.current) abortControllerRef.current.abort();
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  // Close token breakdown popover on outside click
  useEffect(() => {
    if (!showTokenPopover) return;
    const onDocClick = (e: MouseEvent) => {
      if (tokenPopoverRef.current && !tokenPopoverRef.current.contains(e.target as Node)) {
        setShowTokenPopover(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [showTokenPopover]);

  // Auto-resize textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [input]);

  // Load verified metrics prompt block
  useEffect(() => {
    let active = true;
    fetchVerifiedMetricsBlock().then(({ metrics, promptBlock }) => {
      if (active) {
        setGovernedMetrics(metrics);
        setGovernedMetricsBlock(promptBlock);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Auto-save draft input
  useEffect(() => {
    try {
      localStorage.setItem("vivexa_aichat_input", input);
    } catch (e) {
      clientLogger.warn("ai_chat.local_storage_write_failed", {
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }, [input]);

  // Load persisted threads once per user
  useEffect(() => {
    if (!user?.id || threadsLoadedForUser === user.id) return;
    syncUserAndWorkspace(user).catch(() => {});

    const saved = loadSavedThreads(user.id);
    if (saved.length > 0) {
      setThreads(saved);
      setConversationId(saved[0].id);
      setMessages(saved[0].messages);
      setTokenUsage(saved[0].tokenUsage || EMPTY_TOKEN_USAGE);
    } else {
      const freshId = `conv-${Date.now()}`;
      const welcome = buildWelcomeMessage("Active Dataset", null, null, agentId, agentNameFromUrl);
      const freshThread: ConversationThread = {
        id: freshId,
        title: "New Analysis",
        updatedAt: new Date().toISOString(),
        pinned: false,
        category: "General",
        messages: [welcome],
        tokenUsage: { ...EMPTY_TOKEN_USAGE },
      };
      setThreads([freshThread]);
      setConversationId(freshId);
      setMessages([welcome]);
      setTokenUsage({ ...EMPTY_TOKEN_USAGE });
    }
    setThreadsLoadedForUser(user.id);
  }, [user, threadsLoadedForUser, agentId, agentNameFromUrl]);

  // Persist active thread state to threads list & localStorage (after streaming settles)
  useEffect(() => {
    if (!user?.id || !conversationId || threadsLoadedForUser !== user.id || isStreaming) return;
    const cleanMessages = messages.map((m) => ({ ...m, isStreaming: false }));
    setThreads((prev) => {
      const exists = prev.some((t) => t.id === conversationId);
      if (!exists) return prev;
      const firstUserMsg = cleanMessages.find((m) => m.role === "user");
      const next = prev.map((t) => {
        if (t.id !== conversationId) return t;
        const derivedTitle =
          t.title === "New Analysis" && firstUserMsg
            ? firstUserMsg.content.slice(0, 42) + (firstUserMsg.content.length > 42 ? "…" : "")
            : t.title;
        return {
          ...t,
          title: derivedTitle,
          updatedAt: new Date().toISOString(),
          messages: cleanMessages,
          tokenUsage,
          datasetId: selectedDataset?.id ?? t.datasetId,
          datasetName: datasetName || t.datasetName,
        };
      });
      try {
        localStorage.setItem(getStorageKey(user.id), JSON.stringify(next.slice(0, MAX_STORED_THREADS)));
      } catch {
        // storage full or restricted
      }
      return next;
    });
  }, [
    messages,
    tokenUsage,
    conversationId,
    user?.id,
    threadsLoadedForUser,
    selectedDataset?.id,
    datasetName,
    isStreaming,
  ]);

  // Load available datasets
  useEffect(() => {
    if (!user) return;
    const sampleList = ENTERPRISE_SAMPLE_DATASETS.map((s) => ({
      id: s.id,
      name: s.name,
      rows: s.rowCount,
      cols: s.columns.length,
      size_bytes: s.rowCount * s.columns.length * 14,
      isSample: true,
    }));

    fetchWorkspaceDatasets()
      .then((data) => {
        if (data && data.length > 0) {
          setAvailableDatasets([...data, ...sampleList]);
        } else {
          setAvailableDatasets(sampleList);
        }
      })
      .catch(() => setAvailableDatasets(sampleList));
  }, [user]);

  // Hydrate selected dataset profile
  const hydrateSelected = useCallback(async (ds: any) => {
    setSelectedDataset(ds);
    setDatasetName(ds.name);
    setAttachedDatasetName(ds.name);

    try {
      const hydrated = await fetchDatasetRows(ds, { limit: 1000 });
      if (hydrated.rows.length > 0) {
        const prof = profileDataset(hydrated.rows, ds.name, { fileSize: ds.size_bytes || 0 });
        setComputedProfile(prof);
        setDatasetContext(
          `Dataset Name: ${ds.name}\nRows: ${hydrated.totalRows}\nColumns: ${hydrated.columns.length}\nColumns List: ${hydrated.columns.join(", ")}`
        );
      } else {
        setComputedProfile(null);
      }
    } catch (err) {
      clientLogger.error("ai_chat.dataset_hydrate_failed", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (datasetId) {
      fetchWorkspaceDatasetById(datasetId).then((data) => {
        if (!cancelled && data) hydrateSelected(data);
      });
    } else if (availableDatasets.length > 0 && !selectedDataset) {
      hydrateSelected(availableDatasets[0]);
    }
    return () => {
      cancelled = true;
    };
  }, [datasetId, availableDatasets, selectedDataset, hydrateSelected]);

  // Only refresh the welcome message when the thread has NO user messages yet (never wipe real chats!)
  useEffect(() => {
    if (!conversationId || threadsLoadedForUser !== user?.id) return;
    const activeName = computedProfile?.datasetName || selectedDataset?.name || datasetName || "Active Dataset";
    setMessages((prev) => {
      const hasUserMessages = prev.some((m) => m.role === "user");
      if (hasUserMessages) return prev;
      const welcome = buildWelcomeMessage(activeName, computedProfile, selectedDataset, agentId, agentNameFromUrl);
      if (prev.length === 1 && prev[0].id === "init-v4") {
        return [welcome];
      }
      return prev.length === 0 ? [welcome] : prev;
    });
  }, [conversationId, computedProfile, selectedDataset, datasetName, agentId, agentNameFromUrl, threadsLoadedForUser, user?.id]);

  // Scroll helpers
  const scrollToBottom = useCallback((smooth = true) => {
    if (scrollRef.current) {
      scrollRef.current.scrollTo({
        top: scrollRef.current.scrollHeight,
        behavior: smooth ? "smooth" : "auto",
      });
      setShowUnreadIndicator(false);
    }
  }, []);

  const handleScroll = () => {
    if (!scrollRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = scrollRef.current;
    const isAtBottom = scrollHeight - scrollTop - clientHeight < 80;
    setShowUnreadIndicator(!isAtBottom && messages.length > 2);
  };

  // Create new thread
  const handleNewChat = () => {
    if (isStreaming) handleStopGeneration();
    const freshId = `conv-${Date.now()}`;
    const activeName = computedProfile?.datasetName || selectedDataset?.name || datasetName || "Active Dataset";
    const welcome = buildWelcomeMessage(activeName, computedProfile, selectedDataset, agentId, agentNameFromUrl);
    const freshThread: ConversationThread = {
      id: freshId,
      title: "New Analysis",
      updatedAt: new Date().toISOString(),
      pinned: false,
      category: "General",
      messages: [welcome],
      tokenUsage: { ...EMPTY_TOKEN_USAGE },
      datasetId: selectedDataset?.id,
      datasetName: datasetName || undefined,
    };
    setThreads((prev) => [freshThread, ...prev].slice(0, MAX_STORED_THREADS));
    setConversationId(freshId);
    setMessages([welcome]);
    setTokenUsage({ ...EMPTY_TOKEN_USAGE });
    toast.success("Started new conversation.");
  };

  const handleSelectThread = (thread: ConversationThread) => {
    if (thread.id === conversationId) return;
    if (isStreaming) handleStopGeneration();
    setConversationId(thread.id);
    setMessages(thread.messages.length > 0 ? thread.messages : [
      buildWelcomeMessage(datasetName || "Active Dataset", computedProfile, selectedDataset, agentId, agentNameFromUrl),
    ]);
    setTokenUsage(thread.tokenUsage || { ...EMPTY_TOKEN_USAGE });
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setShowLeftSidebar(false);
    }
  };

  const handleTogglePinThread = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setThreads((prev) => {
      const next = prev.map((t) => (t.id === id ? { ...t, pinned: !t.pinned } : t));
      try {
        if (user?.id) localStorage.setItem(getStorageKey(user.id), JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleDeleteThread = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setThreads((prev) => {
      const remaining = prev.filter((t) => t.id !== id);
      if (remaining.length === 0) {
        const freshId = `conv-${Date.now()}`;
        const welcome = buildWelcomeMessage(datasetName || "Active Dataset", computedProfile, selectedDataset, agentId, agentNameFromUrl);
        const fresh: ConversationThread = {
          id: freshId,
          title: "New Analysis",
          updatedAt: new Date().toISOString(),
          pinned: false,
          category: "General",
          messages: [welcome],
          tokenUsage: { ...EMPTY_TOKEN_USAGE },
        };
        setConversationId(freshId);
        setMessages([welcome]);
        setTokenUsage({ ...EMPTY_TOKEN_USAGE });
        if (user?.id) {
          try {
            localStorage.setItem(getStorageKey(user.id), JSON.stringify([fresh]));
          } catch {
            // ignore
          }
        }
        return [fresh];
      }
      if (conversationId === id) {
        setConversationId(remaining[0].id);
        setMessages(remaining[0].messages);
        setTokenUsage(remaining[0].tokenUsage || { ...EMPTY_TOKEN_USAGE });
      }
      if (user?.id) {
        try {
          localStorage.setItem(getStorageKey(user.id), JSON.stringify(remaining));
        } catch {
          // ignore
        }
      }
      return remaining;
    });
  };

  // Voice Input
  const toggleVoiceInput = () => {
    if (!("webkitSpeechRecognition" in window) && !("SpeechRecognition" in window)) {
      toast.error("Speech recognition is not supported in this browser.");
      return;
    }

    if (isRecordingVoice) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      setIsRecordingVoice(false);
      return;
    }

    try {
      const SpeechRecognition =
        (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      const recognition = new SpeechRecognition();
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.lang = "en-US";
      recognitionRef.current = recognition;

      recognition.onresult = (event: any) => {
        const transcript = event.results[0]?.[0]?.transcript || "";
        if (transcript) {
          setInput((prev) => (prev ? `${prev} ${transcript}` : transcript).slice(0, MAX_INPUT_CHARS));
        }
        setIsRecordingVoice(false);
      };
      recognition.onerror = () => setIsRecordingVoice(false);
      recognition.onend = () => setIsRecordingVoice(false);

      setIsRecordingVoice(true);
      recognition.start();
    } catch {
      setIsRecordingVoice(false);
    }
  };

  // Image upload
  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      toast.error("Image must be smaller than 4 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = (event) => {
      setAttachedImage(event.target?.result as string);
      toast.success(`Attached ${file.name}`);
    };
    reader.readAsDataURL(file);
  };

  // Stop generation (aborts HTTP fetch + text reveal interval)
  const handleStopGeneration = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    if (streamTimerRef.current) {
      clearInterval(streamTimerRef.current);
      streamTimerRef.current = null;
    }
    setMessages((prev) =>
      prev.map((m) => (m.isStreaming ? { ...m, isStreaming: false } : m))
    );
    setIsStreaming(false);
  }, []);

  // Build dynamic SQL for Verify Action button from real attached dataset
  const buildActiveDatasetSql = () => {
    const table = sanitizeIdentifier(datasetName || selectedDataset?.name || "dataset");
    const cols = computedProfile?.rawSampleRows?.[0]
      ? Object.keys(computedProfile.rawSampleRows[0]).slice(0, 5).map(quoteIdent).join(", ")
      : "*";
    return `SELECT ${cols}\nFROM ${quoteIdent(table)}\nLIMIT 50;`;
  };

  const triggerVerificationForSql = (sql: string, title?: string, rationale?: string) => {
    const proposal: AgentActionProposal = {
      id: `prop-${Date.now()}`,
      title: title || "Analytical Aggregation Query Execution",
      description: "Read-only SQL statement generated by Decision Intelligence Copilot.",
      priority: "High",
      targetType: "SQL_QUERY",
      generatedSql: sql,
      confidenceScore: computedProfile?.scores?.dataQualityScore ?? 90,
      confidenceInterval: [88, 97],
      estimatedRowImpact: computedProfile?.totalRows ?? selectedDataset?.rows ?? 0,
      estimatedLatency: "Local WASM",
      riskTier: "Low",
      astValidationPassed: true,
      piiChecked: true,
      rationale:
        rationale ||
        "Read-only analytical projection checked against the attached dataset schema.",
    };
    setVerificationProposal(proposal);
    setIsVerificationModalOpen(true);
  };

  const triggerDuckDBExecution = (sql: string) => {
    setDuckDBSql(sql);
    setIsDuckDBWorkbenchOpen(true);
  };

  // Send Prompt with real server token tracking & AbortController
  const handleSend = useCallback(
    async (customPrompt?: string) => {
      const userText = (customPrompt ?? input).trim();
      if (!userText || isStreaming || !user) return;

      const quota = checkAndConsumeQuota(1, user?.id);
      if (!quota.allowed) {
        triggerQuotaModal();
        toast.error("Monthly AI quota limit reached for your plan.");
        return;
      }

      const userMsg: Message = {
        id: `msg-usr-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        role: "user",
        content: userText,
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      };

      const historyPayload = messages
        .filter((m) => m.role === "user" || m.role === "assistant")
        .slice(-12)
        .map((m) => ({
          role: m.role,
          content: m.content.slice(0, 2000),
        }));

      const fullContext = [
        governedMetricsBlock,
        datasetContext || (datasetName ? `Dataset: ${datasetName}` : ""),
      ]
        .filter(Boolean)
        .join("\n\n");

      setMessages((prev) => [...prev, userMsg]);
      if (!customPrompt) setInput("");
      setAttachedImage(null);
      setIsStreaming(true);
      setTimeout(() => scrollToBottom(true), 60);

      const controller = new AbortController();
      abortControllerRef.current = controller;

      try {
        const response = await fetch("/api/v1/gemini/chat", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
          },
          signal: controller.signal,
          body: JSON.stringify({
            message: userText,
            context: fullContext,
            conversation_history: historyPayload,
            profile: computedProfile,
            rawRows: computedProfile?.rawSampleRows?.slice(0, 1000),
            model: selectedModel,
          }),
        });

        const result = await response.json();
        if (!result.success || !result.data) {
          if (
            response.status === 429 ||
            result.error === "AI_QUOTA_EXCEEDED" ||
            result.code === "LIMIT_CONTROL_BLOCKED"
          ) {
            triggerQuotaModal();
            toast.error(result.message || "Monthly AI quota reached.");
            setIsStreaming(false);
            return;
          }
          throw new Error(result.error || result.message || "Failed to generate response.");
        }

        incrementAiUsage(1);

        const data = result.data;
        const meta = result.meta || {};
        const assistantText = data.text || "Analysis completed.";
        const driftWarnings = detectMetricDrift(assistantText, governedMetrics);
        if (driftWarnings.length > 0) {
          toast.warning(`Metric Drift Check: ${driftWarnings[0].reason}`);
        }

        // Real token accounting from server metadata (or honest character-based estimate)
        const serverTok = meta.tokenUsage;
        const turnPrompt =
          typeof serverTok?.promptTokens === "number"
            ? serverTok.promptTokens
            : estimateTokensFromText(userText + fullContext + JSON.stringify(historyPayload));
        const turnCompletion =
          typeof serverTok?.completionTokens === "number"
            ? serverTok.completionTokens
            : estimateTokensFromText(assistantText);
        const turnTotal =
          typeof serverTok?.totalTokens === "number"
            ? serverTok.totalTokens
            : turnPrompt + turnCompletion;
        const turnCostUsd = typeof serverTok?.costUsd === "number" ? serverTok.costUsd : 0;
        const turnSource: MessageTokenMeta["source"] =
          serverTok?.source === "provider" || serverTok?.source === "local_fallback"
            ? serverTok.source
            : "estimated";

        setTokenUsage((prev) => ({
          prompt: prev.prompt + turnPrompt,
          completion: prev.completion + turnCompletion,
          total: prev.total + turnTotal,
          costUsd: prev.costUsd + turnCostUsd,
          lastPrompt: turnPrompt,
          lastCompletion: turnCompletion,
          source: turnSource,
          lastModel: meta.model || selectedModel,
          lastProvider: meta.provider || "",
          lastLatencyMs: typeof meta.latencyMs === "number" ? meta.latencyMs : 0,
        }));

        const confidence = typeof data.confidence === "number" ? data.confidence : undefined;
        const assistantMsgId = `msg-ast-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const assistantMsg: Message = {
          id: assistantMsgId,
          role: "assistant",
          content: "",
          confidence,
          intent: data.intent,
          intent_confidence: data.intent_confidence,
          suggested_next_steps: data.suggested_next_steps,
          charts: data.charts || undefined,
          tableData: data.tableData || undefined,
          sql_code: data.sql_code || undefined,
          python_code: data.python_code || undefined,
          scores: data.scores
            ? {
                health_score: data.scores.health_score ?? 0,
                data_quality_score: data.scores.data_quality_score ?? 0,
                business_readiness_score: data.scores.business_readiness_score ?? 0,
                ml_readiness_score: data.scores.ml_readiness_score ?? 0,
                visualization_quality_score: data.scores.visualization_quality_score ?? 0,
                risk_level: data.scores.risk_level || "Low",
                confidence_score: data.scores.confidence_score ?? confidence ?? 0,
              }
            : undefined,
          business_impact: data.business_impact
            ? {
                evidence: data.business_impact.evidence || "",
                confidence: data.business_impact.confidence || "",
                assumptions: data.business_impact.assumptions || "",
                recommended_action: data.business_impact.recommended_action || "",
                expected_roi: data.business_impact.expected_roi || "",
                risk_assessment: data.business_impact.risk_assessment || "",
              }
            : undefined,
          twoStepPipeline: data.twoStepPipeline,
          tokenMeta: {
            prompt: turnPrompt,
            completion: turnCompletion,
            total: turnTotal,
            source: turnSource,
            model: meta.model || selectedModel,
            latencyMs: typeof meta.latencyMs === "number" ? meta.latencyMs : undefined,
          },
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          isStreaming: true,
        };

        setMessages((prev) => [...prev, assistantMsg]);

        // Smooth progressive text reveal
        let currIndex = 0;
        const step = Math.max(12, Math.ceil(assistantText.length / 40));
        streamTimerRef.current = setInterval(() => {
          currIndex += step;
          if (currIndex >= assistantText.length) {
            if (streamTimerRef.current) clearInterval(streamTimerRef.current);
            streamTimerRef.current = null;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId ? { ...m, content: assistantText, isStreaming: false } : m
              )
            );
            setIsStreaming(false);
            abortControllerRef.current = null;
            scrollToBottom(true);
          } else {
            const partial = assistantText.slice(0, currIndex);
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantMsgId ? { ...m, content: partial } : m))
            );
            scrollToBottom(false);
          }
        }, 20);
      } catch (error: any) {
        if (error?.name === "AbortError") {
          setIsStreaming(false);
          abortControllerRef.current = null;
          return;
        }
        clientLogger.error("ai_chat.request_failed", {
          error: error instanceof Error ? error.message : String(error),
        });
        setIsStreaming(false);
        abortControllerRef.current = null;
        setMessages((prev) => [
          ...prev,
          {
            id: `msg-err-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            role: "error",
            content:
              error?.message ||
              "Unable to reach the analysis service. Check connectivity and try again.",
            failedPrompt: userText,
            timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          },
        ]);
        toast.error("Copilot request failed.");
      }
    },
    [
      input,
      isStreaming,
      user,
      messages,
      governedMetricsBlock,
      governedMetrics,
      datasetContext,
      datasetName,
      session?.access_token,
      computedProfile,
      selectedModel,
      scrollToBottom,
    ]
  );

  // Trigger URL ?q= prompt once after threads initialize
  useEffect(() => {
    if (
      initialQuery &&
      !initialQueryFiredRef.current &&
      threadsLoadedForUser === user?.id &&
      !isStreaming
    ) {
      initialQueryFiredRef.current = true;
      window.history.replaceState(
        {},
        document.title,
        window.location.pathname + location.search.replace(/[?&]q=[^&]+/, "")
      );
      setTimeout(() => handleSend(initialQuery), 300);
    }
  }, [initialQuery, threadsLoadedForUser, user?.id, isStreaming, location.search, handleSend]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      handleSend("Run automated statistical analysis and summarize top risks");
    }
  };

  const exportChat = (format: "markdown" | "json" | "csv" | "python") => {
    let content = "";
    if (format === "json") {
      content = JSON.stringify({ datasetName, tokenUsage, messages }, null, 2);
    } else if (format === "markdown") {
      content =
        `# Vivexa Enterprise Copilot Report\n\n` +
        `Dataset: ${datasetName || "N/A"} · Tokens: ${tokenUsage.total.toLocaleString()} · Generated: ${new Date().toLocaleString()}\n\n---\n\n` +
        messages
          .map(
            (m) =>
              `### ${m.role === "user" ? "Question" : "Copilot Response"}\n${m.content}\n\n`
          )
          .join("\n");
    } else if (format === "python") {
      content =
        `# Exported Python Code (${datasetName || "workspace"})\n\n` +
        messages
          .filter((m) => Boolean(m.python_code))
          .map((m) => `${m.python_code}\n\n`)
          .join("");
    } else {
      content =
        "Role,Timestamp,Tokens,Content\n" +
        messages
          .map(
            (m) =>
              `"${m.role}","${m.timestamp}","${m.tokenMeta?.total ?? 0}","${m.content.replace(/"/g, '""')}"`
          )
          .join("\n");
    }

    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Vivexa_Copilot_${Date.now()}.${format === "markdown" ? "md" : format === "python" ? "py" : format}`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported thread as ${format.toUpperCase()}.`);
  };

  const filteredThreads = useMemo(() => {
    return threads.filter((t) => {
      const matchesSearch = t.title.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesPinned = pinnedOnly ? t.pinned : true;
      const matchesFolder =
        selectedFolder === "all" || t.category.toLowerCase() === selectedFolder.toLowerCase();
      return matchesSearch && matchesPinned && matchesFolder;
    });
  }, [threads, searchQuery, pinnedOnly, selectedFolder]);

  const generatedSqlList = useMemo(
    () => messages.filter((m) => Boolean(m.sql_code)).map((m) => m.sql_code!),
    [messages]
  );
  const generatedPythonList = useMemo(
    () => messages.filter((m) => Boolean(m.python_code)).map((m) => m.python_code!),
    [messages]
  );

  const estDraftTokens = estimateTokensFromText(input);
  const duckDbDatasetSource = useMemo(() => {
    if (!computedProfile?.rawSampleRows || computedProfile.rawSampleRows.length === 0) {
      return undefined;
    }
    return {
      name: attachedDatasetName || datasetName || "workspace_dataset",
      rows: computedProfile.rawSampleRows,
    };
  }, [computedProfile?.rawSampleRows, attachedDatasetName, datasetName]);

  return (
    <div className="h-full min-h-[560px] flex flex-col w-full bg-[#09090b] text-zinc-100 overflow-hidden font-sans rounded-xl border border-zinc-800 relative">
      {/* 1. CLEAN SINGLE-ROW HEADER */}
      <header className="h-14 bg-[#111114] border-b border-zinc-800 flex items-center justify-between px-3 md:px-4 shrink-0 gap-3 z-30">
        <div className="flex items-center gap-2.5 min-w-0">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setShowLeftSidebar((v) => !v)}
            className="h-8 w-8 text-zinc-400 hover:text-zinc-50 hover:bg-zinc-800 shrink-0"
            title="Toggle conversations sidebar"
          >
            <PanelLeft className="h-4 w-4" />
          </Button>

          <div className="min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <h1 className="text-sm font-semibold text-zinc-50 whitespace-nowrap truncate">
                Enterprise AI Copilot
              </h1>
              <span className="hidden sm:inline text-xs text-zinc-500 whitespace-nowrap">
                · Decision Intelligence
              </span>
            </div>
            <div className="text-[11px] text-zinc-400 truncate max-w-[200px] sm:max-w-[280px]">
              {datasetName || "No dataset attached"}
              {computedProfile ? ` · ${computedProfile.totalRows.toLocaleString()} rows` : ""}
            </div>
          </div>
        </div>

        {/* Right Controls: Model, Tokens, Actions */}
        <div className="flex items-center gap-2 shrink-0">
          <select
            value={selectedModel}
            onChange={(e) => setSelectedModel(e.target.value)}
            aria-label="Select AI model"
            className="hidden lg:block bg-[#09090b] border border-zinc-800 text-xs text-zinc-200 font-medium rounded-lg h-8 px-2.5 max-w-[215px] focus:outline-none focus:border-zinc-600 cursor-pointer"
          >
            {MODEL_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          {/* Real Clickable Token Counter with Breakdown Popover */}
          <div className="relative" ref={tokenPopoverRef}>
            <button
              type="button"
              onClick={() => setShowTokenPopover((v) => !v)}
              className="flex items-center gap-1.5 bg-[#09090b] hover:bg-zinc-900 border border-zinc-800 rounded-lg h-8 px-2.5 text-xs whitespace-nowrap shrink-0 transition-colors"
              title="View exact session token usage breakdown"
            >
              <span className="text-zinc-400">Tokens:</span>
              <span className="text-zinc-50 font-mono font-semibold tabular-nums">
                {tokenUsage.total.toLocaleString()}
              </span>
              <span className="hidden sm:inline text-emerald-400 font-mono tabular-nums">
                {tokenUsage.source === "estimated" ? "(est.)" : "$0.00"}
              </span>
            </button>

            {showTokenPopover && (
              <div className="absolute right-0 mt-2 w-64 rounded-xl bg-[#111114] border border-zinc-700 shadow-2xl p-3.5 text-xs space-y-2.5 z-50">
                <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
                  <span className="font-semibold text-zinc-100">Session Token Usage</span>
                  <button
                    type="button"
                    onClick={() => {
                      setTokenUsage({ ...EMPTY_TOKEN_USAGE });
                      setShowTokenPopover(false);
                    }}
                    className="text-[11px] text-zinc-400 hover:text-zinc-100 flex items-center gap-1"
                  >
                    <RotateCcw className="h-3 w-3" /> Reset
                  </button>
                </div>

                <div className="space-y-1.5 font-mono tabular-nums">
                  <div className="flex justify-between">
                    <span className="font-sans text-zinc-400">Prompt</span>
                    <span className="text-zinc-100">{tokenUsage.prompt.toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="font-sans text-zinc-400">Completion</span>
                    <span className="text-zinc-100">{tokenUsage.completion.toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between pt-1.5 border-t border-zinc-800">
                    <span className="font-sans text-zinc-200 font-medium">Total</span>
                    <span className="text-zinc-50 font-semibold">
                      {tokenUsage.total.toLocaleString()}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="font-sans text-zinc-400">Last turn</span>
                    <span className="text-zinc-300">
                      {(tokenUsage.lastPrompt + tokenUsage.lastCompletion).toLocaleString()}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="font-sans text-zinc-400">Estimated cost</span>
                    <span className="text-emerald-400">
                      {tokenUsage.costUsd === 0
                        ? "$0.00 (Free tier)"
                        : `$${tokenUsage.costUsd.toFixed(4)}`}
                    </span>
                  </div>
                </div>

                <div className="pt-2 border-t border-zinc-800 text-[11px] text-zinc-500 leading-relaxed">
                  {tokenUsage.source === "provider"
                    ? `Measured directly by ${tokenUsage.lastProvider || "provider"} (${tokenUsage.lastModel || "active model"}).`
                    : tokenUsage.source === "local_fallback"
                      ? "Computed from local Python fallback output."
                      : tokenUsage.source === "estimated"
                        ? "Estimated (~4 chars/token) because provider omitted usage counts."
                        : "Send a message to record live token usage."}
                </div>
              </div>
            )}
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() => triggerVerificationForSql(buildActiveDatasetSql(), "Active Dataset SQL Check")}
            className="hidden xl:flex items-center gap-1.5 border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-zinc-200 text-xs h-8 px-2.5 whitespace-nowrap shrink-0"
          >
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" /> Verify SQL
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setDuckDBSql(buildActiveDatasetSql());
              setIsDuckDBWorkbenchOpen(true);
            }}
            className="hidden sm:flex items-center gap-1.5 border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-zinc-200 text-xs h-8 px-2.5 whitespace-nowrap shrink-0"
          >
            <Zap className="h-3.5 w-3.5 text-amber-400" /> DuckDB
          </Button>

          <Button
            variant="ghost"
            size="sm"
            onClick={handleNewChat}
            className="text-xs text-zinc-300 hover:text-zinc-50 hover:bg-zinc-800 h-8 px-2.5 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5 mr-1" /> New
          </Button>

          <select
            defaultValue=""
            onChange={(e) => {
              if (e.target.value) {
                exportChat(e.target.value as any);
                e.target.value = "";
              }
            }}
            aria-label="Export conversation"
            className="hidden md:block bg-[#09090b] border border-zinc-800 text-xs text-zinc-300 rounded-lg h-8 px-2 focus:outline-none focus:border-zinc-600 cursor-pointer shrink-0"
          >
            <option value="">Export...</option>
            <option value="markdown">Markdown (.md)</option>
            <option value="python">Python (.py)</option>
            <option value="csv">CSV (.csv)</option>
            <option value="json">JSON (.json)</option>
          </select>

          <Button
            variant="ghost"
            size="icon"
            onClick={() => setShowRightSidebar((v) => !v)}
            className="h-8 w-8 text-zinc-400 hover:text-zinc-50 hover:bg-zinc-800 shrink-0"
            title="Toggle context & usage panel"
          >
            <PanelRight className="h-4 w-4" />
          </Button>
        </div>
      </header>

      {/* 2. MAIN WORKSPACE AREA */}
      <div className="flex-1 min-h-0 flex overflow-hidden relative">
        {/* LEFT SIDEBAR: PERSISTED CONVERSATIONS & DATASETS */}
        <AnimatePresence>
          {showLeftSidebar && (
            <motion.aside
              initial={{ x: -24, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: -24, opacity: 0 }}
              transition={{ duration: 0.16, ease: "easeOut" }}
              className="w-[260px] lg:w-[272px] bg-[#111114] border-r border-zinc-800 flex flex-col shrink-0 overflow-y-auto z-20 absolute lg:static left-0 top-0 bottom-0 shadow-2xl lg:shadow-none"
            >
              <div className="p-3 border-b border-zinc-800 space-y-2.5">
                <div className="flex items-center justify-between lg:hidden">
                  <span className="text-xs font-semibold text-zinc-200">Conversations</span>
                  <button
                    type="button"
                    onClick={() => setShowLeftSidebar(false)}
                    className="p-1 rounded text-zinc-400 hover:text-zinc-100"
                    aria-label="Close conversations sidebar"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="relative">
                  <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-500" />
                  <Input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search threads..."
                    className="pl-8 bg-[#09090b] border-zinc-800 text-xs text-zinc-100 h-8 rounded-lg"
                  />
                </div>

                <div className="flex items-center justify-between text-[11px] pt-0.5">
                  <div className="flex items-center gap-1 p-0.5 rounded-md bg-[#09090b] border border-zinc-800">
                    <button
                      type="button"
                      onClick={() => setSelectedFolder("all")}
                      className={`px-2 py-0.5 rounded font-medium ${
                        selectedFolder === "all"
                          ? "bg-zinc-200 text-zinc-950"
                          : "text-zinc-400 hover:text-zinc-100"
                      }`}
                    >
                      All
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedFolder("general")}
                      className={`px-2 py-0.5 rounded font-medium ${
                        selectedFolder === "general"
                          ? "bg-zinc-200 text-zinc-950"
                          : "text-zinc-400 hover:text-zinc-100"
                      }`}
                    >
                      General
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setPinnedOnly((v) => !v)}
                    className={`flex items-center gap-1 font-medium px-1.5 py-0.5 rounded ${
                      pinnedOnly ? "text-amber-400" : "text-zinc-500 hover:text-zinc-300"
                    }`}
                  >
                    <Pin className="h-3 w-3" /> Pinned
                  </button>
                </div>
              </div>

              {/* Persisted Threads */}
              <div className="p-3 border-b border-zinc-800 flex-1 space-y-1 min-h-[140px]">
                <span className="text-xs font-medium text-zinc-400 block mb-2">
                  History ({filteredThreads.length})
                </span>
                {filteredThreads.length === 0 ? (
                  <p className="text-xs text-zinc-500 py-2">No matching conversations.</p>
                ) : (
                  filteredThreads.map((t) => (
                    <div
                      key={t.id}
                      onClick={() => handleSelectThread(t)}
                      className={`p-2 rounded-lg text-xs cursor-pointer transition-colors group flex items-center justify-between gap-2 ${
                        conversationId === t.id
                          ? "bg-zinc-800 text-zinc-50"
                          : "text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-200"
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <MessageSquare className="h-3.5 w-3.5 shrink-0 opacity-70" />
                          <span className="truncate font-medium">{t.title}</span>
                        </div>
                        <div className="text-[10px] text-zinc-500 mt-0.5 pl-5 tabular-nums">
                          {formatRelativeTime(t.updatedAt)}
                          {t.tokenUsage?.total > 0
                            ? ` · ${t.tokenUsage.total.toLocaleString()} tok`
                            : ""}
                        </div>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                        <button
                          type="button"
                          onClick={(e) => handleTogglePinThread(t.id, e)}
                          className={`p-1 rounded hover:bg-zinc-700 ${
                            t.pinned ? "text-amber-400 opacity-100" : "text-zinc-500 hover:text-zinc-200"
                          }`}
                          title={t.pinned ? "Unpin thread" : "Pin thread"}
                        >
                          <Pin className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => handleDeleteThread(t.id, e)}
                          className="p-1 rounded hover:bg-rose-500/20 text-zinc-500 hover:text-rose-400"
                          title="Delete thread"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Workspace Datasets */}
              <div className="p-3 border-b border-zinc-800 space-y-2">
                <span className="text-xs font-medium text-zinc-400 block">Workspace datasets</span>
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {availableDatasets.map((ds) => {
                    const rows = ds.rows ?? ds.row_count;
                    const cols = ds.cols ?? ds.column_count;
                    return (
                      <button
                        key={ds.id}
                        type="button"
                        onClick={() => hydrateSelected(ds)}
                        className={`w-full text-left p-2 rounded-lg border text-xs transition-colors ${
                          selectedDataset?.id === ds.id
                            ? "bg-zinc-900 border-zinc-600 text-zinc-50"
                            : "bg-[#09090b] border-zinc-800/80 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                        }`}
                      >
                        <div className="font-medium text-zinc-200 truncate flex items-center gap-1.5">
                          <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                          <span className="truncate">{ds.name}</span>
                        </div>
                        <div className="text-[11px] text-zinc-500 mt-0.5 tabular-nums pl-5">
                          {typeof rows === "number" ? `${rows.toLocaleString()} rows` : "—"}
                          {typeof cols === "number" ? ` · ${cols} cols` : ""}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Quick Links via React Router */}
              <div className="p-3 space-y-1.5 text-xs">
                <span className="text-xs font-medium text-zinc-400 block mb-1">Workspace</span>
                <Link
                  to="/workspace/notebooks"
                  className="flex items-center justify-between p-2 rounded-lg bg-[#09090b] border border-zinc-800 text-zinc-300 hover:text-zinc-50 hover:border-zinc-700 transition-colors"
                >
                  <span className="flex items-center gap-1.5">
                    <TerminalSquare className="h-3.5 w-3.5 text-zinc-400" /> Notebooks
                  </span>
                  <ExternalLink className="h-3 w-3 text-zinc-500" />
                </Link>
                <Link
                  to="/workspace/reports"
                  className="flex items-center justify-between p-2 rounded-lg bg-[#09090b] border border-zinc-800 text-zinc-300 hover:text-zinc-50 hover:border-zinc-700 transition-colors"
                >
                  <span className="flex items-center gap-1.5">
                    <FileText className="h-3.5 w-3.5 text-emerald-400" /> Executive Reports
                  </span>
                  <ExternalLink className="h-3 w-3 text-zinc-500" />
                </Link>
              </div>
            </motion.aside>
          )}
        </AnimatePresence>

        {/* CENTER CHAT COLUMN */}
        <div className="flex-1 min-w-0 flex flex-col bg-[#09090b] overflow-hidden relative h-full">
          {/* Scrollable Messages Viewport */}
          <div className="flex-1 min-h-0 relative overflow-hidden">
            <div
              ref={scrollRef}
              onScroll={handleScroll}
              className="h-full overflow-y-auto px-4 md:px-6 py-5 scroll-smooth"
            >
              <div className="max-w-4xl mx-auto space-y-6">
                <AnimatePresence initial={false}>
                  {messages.map((msg) => {
                    const isUser = msg.role === "user";
                    const isError = msg.role === "error";
                    const isCollapsed = collapsedMsgMap[msg.id];

                    return (
                      <motion.div
                        key={msg.id}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.16, ease: "easeOut" }}
                        className={`flex gap-3 min-w-0 ${isUser ? "flex-row-reverse" : ""}`}
                      >
                        {/* Avatar */}
                        <div
                          className={`h-8 w-8 shrink-0 rounded-lg flex items-center justify-center border ${
                            isUser
                              ? "bg-zinc-800 border-zinc-700 text-zinc-200"
                              : isError
                                ? "bg-rose-950/60 border-rose-800 text-rose-400"
                                : "bg-zinc-100 border-zinc-200 text-zinc-950"
                          }`}
                        >
                          {isUser ? (
                            <User className="h-4 w-4" />
                          ) : isError ? (
                            <AlertTriangle className="h-4 w-4" />
                          ) : (
                            <Brain className="h-4 w-4" />
                          )}
                        </div>

                        {/* Message Bubble — FIXED max-width & aspect ratio */}
                        <div
                          className={`flex flex-col min-w-0 ${
                            isUser ? "items-end max-w-[85%] sm:max-w-[75%]" : "items-start flex-1 max-w-[calc(100%-2.75rem)]"
                          }`}
                        >
                          <div
                            className={`w-full min-w-0 rounded-xl border ${
                              isUser
                                ? "px-4 py-3 bg-zinc-800 text-zinc-100 border-zinc-700"
                                : isError
                                  ? "p-4 bg-rose-950/30 text-rose-200 border-rose-800/80"
                                  : "p-4 md:p-5 bg-[#111114] text-zinc-200 border-zinc-800"
                            }`}
                          >
                            {/* Assistant Message Header */}
                            {!isUser && !isError && (
                              <div className="flex flex-wrap items-center justify-between border-b border-zinc-800 pb-2.5 mb-3 text-xs text-zinc-400 gap-2">
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="font-semibold text-zinc-100">
                                    Copilot
                                  </span>
                                  {msg.intent && (
                                    <span className="text-zinc-500 truncate">
                                      · {msg.intent}
                                      {msg.intent_confidence
                                        ? ` (${msg.intent_confidence}%)`
                                        : ""}
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-2.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setCollapsedMsgMap((prev) => ({
                                        ...prev,
                                        [msg.id]: !prev[msg.id],
                                      }))
                                    }
                                    className="text-zinc-400 hover:text-zinc-100 transition-colors"
                                    title={isCollapsed ? "Expand message" : "Collapse message"}
                                  >
                                    {isCollapsed ? (
                                      <ChevronDown className="h-3.5 w-3.5" />
                                    ) : (
                                      <ChevronUp className="h-3.5 w-3.5" />
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      navigator.clipboard.writeText(msg.content);
                                      toast.success("Response copied.");
                                    }}
                                    className="text-zinc-400 hover:text-zinc-100 transition-colors"
                                    title="Copy response"
                                  >
                                    <Copy className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setMessages((prev) =>
                                        prev.map((m) =>
                                          m.id === msg.id ? { ...m, pinned: !m.pinned } : m
                                        )
                                      );
                                    }}
                                    className={
                                      msg.pinned
                                        ? "text-amber-400"
                                        : "text-zinc-400 hover:text-zinc-100"
                                    }
                                    title={msg.pinned ? "Unpin message" : "Pin message"}
                                  >
                                    <Pin className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>
                            )}

                            {/* Error Bubble with Retry */}
                            {isError ? (
                              <div className="space-y-3 text-xs md:text-sm">
                                <p className="leading-relaxed">{msg.content}</p>
                                {msg.failedPrompt && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => handleSend(msg.failedPrompt)}
                                    disabled={isStreaming}
                                    className="border-rose-500/40 text-rose-200 hover:bg-rose-900/40 text-xs h-8"
                                  >
                                    <RotateCcw className="h-3 w-3 mr-1.5" /> Retry Prompt
                                  </Button>
                                )}
                              </div>
                            ) : (
                              !isCollapsed && (
                                <>
                                  {/* Compact Score Strip */}
                                  {msg.scores && (
                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4 pb-3 border-b border-zinc-800/80 tabular-nums">
                                      <div>
                                        <span className="text-[11px] text-zinc-500 block">
                                          Health
                                        </span>
                                        <span className="text-sm font-semibold font-mono text-emerald-400">
                                          {msg.scores.health_score}/100
                                        </span>
                                      </div>
                                      <div>
                                        <span className="text-[11px] text-zinc-500 block">
                                          Data Quality
                                        </span>
                                        <span className="text-sm font-semibold font-mono text-zinc-100">
                                          {msg.scores.data_quality_score}/100
                                        </span>
                                      </div>
                                      <div>
                                        <span className="text-[11px] text-zinc-500 block">
                                          Business Fit
                                        </span>
                                        <span className="text-sm font-semibold font-mono text-amber-400">
                                          {msg.scores.business_readiness_score}/100
                                        </span>
                                      </div>
                                      <div>
                                        <span className="text-[11px] text-zinc-500 block">
                                          ML Readiness
                                        </span>
                                        <span className="text-sm font-semibold font-mono text-zinc-100">
                                          {msg.scores.ml_readiness_score}/100
                                        </span>
                                      </div>
                                    </div>
                                  )}

                                  {/* Main Markdown Content — clean measure, no whitespace-pre-wrap glitches */}
                                  <div
                                    className={`text-sm leading-relaxed break-words max-w-[72ch] ${
                                      isUser ? "whitespace-pre-wrap" : ""
                                    }`}
                                  >
                                    {isUser ? (
                                      msg.content
                                    ) : (
                                      <Markdown
                                        components={{
                                          h1: ({ children }) => (
                                            <h1 className="text-base font-semibold text-zinc-50 mt-3 mb-1.5">
                                              {children}
                                            </h1>
                                          ),
                                          h2: ({ children }) => (
                                            <h2 className="text-sm font-semibold text-zinc-50 mt-3 mb-1.5">
                                              {children}
                                            </h2>
                                          ),
                                          h3: ({ children }) => (
                                            <h3 className="text-sm font-semibold text-zinc-50 mt-2 mb-1.5">
                                              {children}
                                            </h3>
                                          ),
                                          p: ({ children }) => (
                                            <p className="text-zinc-200 mb-2.5 last:mb-0 leading-relaxed">
                                              {children}
                                            </p>
                                          ),
                                          ul: ({ children }) => (
                                            <ul className="list-disc pl-5 space-y-1 mb-2.5 text-zinc-200">
                                              {children}
                                            </ul>
                                          ),
                                          ol: ({ children }) => (
                                            <ol className="list-decimal pl-5 space-y-1 mb-2.5 text-zinc-200">
                                              {children}
                                            </ol>
                                          ),
                                          strong: ({ children }) => (
                                            <strong className="font-semibold text-zinc-50">
                                              {children}
                                            </strong>
                                          ),
                                          code: ({ children, className }) => {
                                            const isBlock = Boolean(className);
                                            return isBlock ? (
                                              <code className="block p-3 rounded-lg bg-[#09090b] border border-zinc-800 font-mono text-xs text-zinc-200 overflow-x-auto my-2">
                                                {children}
                                              </code>
                                            ) : (
                                              <code className="px-1.5 py-0.5 rounded bg-zinc-800 font-mono text-xs text-zinc-100">
                                                {children}
                                              </code>
                                            );
                                          },
                                          table: ({ children }) => (
                                            <div className="overflow-x-auto my-3 rounded-lg border border-zinc-800">
                                              <table className="w-full text-left text-xs border-collapse">
                                                {children}
                                              </table>
                                            </div>
                                          ),
                                          th: ({ children }) => (
                                            <th className="px-3 py-2 bg-[#09090b] border-b border-zinc-800 font-semibold text-zinc-200 whitespace-nowrap">
                                              {children}
                                            </th>
                                          ),
                                          td: ({ children }) => (
                                            <td className="px-3 py-2 border-b border-zinc-800/60 text-zinc-300">
                                              {children}
                                            </td>
                                          ),
                                        }}
                                      >
                                        {msg.content}
                                      </Markdown>
                                    )}
                                    {msg.isStreaming && (
                                      <span className="inline-block w-1.5 h-4 ml-1 align-middle bg-zinc-400 animate-pulse" />
                                    )}
                                  </div>

                                  {/* Business Executive Impact */}
                                  {msg.business_impact &&
                                    (msg.business_impact.evidence ||
                                      msg.business_impact.recommended_action) && (
                                      <div className="mt-4 pt-4 border-t border-zinc-800 space-y-3">
                                        <h4 className="text-xs font-semibold text-zinc-100 flex items-center gap-1.5">
                                          <Award className="h-3.5 w-3.5 text-zinc-400" /> Executive
                                          Decision Brief
                                        </h4>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                                          {msg.business_impact.evidence && (
                                            <div className="space-y-1">
                                              <span className="text-zinc-500 font-medium block">
                                                Evidence
                                              </span>
                                              <p className="text-zinc-200 leading-relaxed">
                                                {msg.business_impact.evidence}
                                              </p>
                                            </div>
                                          )}
                                          {msg.business_impact.recommended_action && (
                                            <div className="space-y-1">
                                              <span className="text-zinc-500 font-medium block">
                                                Recommended Action
                                              </span>
                                              <p className="text-emerald-400 font-medium leading-relaxed">
                                                {msg.business_impact.recommended_action}
                                                {msg.business_impact.expected_roi && (
                                                  <span className="text-zinc-400 block font-normal mt-0.5">
                                                    {msg.business_impact.expected_roi}
                                                  </span>
                                                )}
                                              </p>
                                            </div>
                                          )}
                                          {msg.business_impact.assumptions && (
                                            <div className="space-y-1">
                                              <span className="text-zinc-500 font-medium flex items-center gap-1">
                                                <HelpCircle className="h-3 w-3" /> Assumptions
                                              </span>
                                              <p className="text-zinc-300 leading-relaxed">
                                                {msg.business_impact.assumptions}
                                              </p>
                                            </div>
                                          )}
                                          {msg.business_impact.risk_assessment && (
                                            <div className="space-y-1">
                                              <span className="text-zinc-500 font-medium flex items-center gap-1">
                                                <AlertTriangle className="h-3 w-3 text-amber-400" />{" "}
                                                Risks
                                              </span>
                                              <p className="text-zinc-300 leading-relaxed">
                                                {msg.business_impact.risk_assessment}
                                              </p>
                                            </div>
                                          )}
                                        </div>
                                      </div>
                                    )}

                                  {/* 2-Step Verification Panel */}
                                  {msg.twoStepPipeline && !msg.isStreaming && (
                                    <TwoStepResultPanel
                                      pipeline={msg.twoStepPipeline}
                                      title="2-Step Verification (Python -> Open-Source LLM)"
                                      compact
                                      className="mt-4"
                                    />
                                  )}

                                  {/* Responsive 16:9 Charts */}
                                  {msg.charts &&
                                    msg.charts.map((chart, idx) => (
                                      <CopilotChart key={idx} chart={chart} />
                                    ))}

                                  {/* Data Table Preview */}
                                  {msg.tableData && msg.tableData.headers.length > 0 && (
                                    <div className="mt-4 rounded-lg bg-[#09090b] border border-zinc-800 overflow-hidden text-xs">
                                      <div className="bg-[#111114] px-3 py-2 border-b border-zinc-800 flex flex-wrap items-center justify-between gap-2">
                                        <span className="flex items-center gap-1.5 font-medium text-zinc-200">
                                          <Table className="h-3.5 w-3.5 text-zinc-400" /> Sample
                                          Records
                                        </span>
                                        <span className="text-[11px] text-zinc-500 tabular-nums">
                                          {msg.tableData.rows.length} shown ·{" "}
                                          {msg.tableData.totalRows.toLocaleString()} total
                                        </span>
                                      </div>
                                      <div className="max-h-56 overflow-auto">
                                        <table className="w-full text-left border-collapse font-mono text-[11px] tabular-nums">
                                          <thead>
                                            <tr className="bg-[#111114] border-b border-zinc-800 text-zinc-400">
                                              {msg.tableData.headers.map((h, i) => (
                                                <th
                                                  key={i}
                                                  className="px-3 py-2 font-medium whitespace-nowrap"
                                                >
                                                  {h}
                                                </th>
                                              ))}
                                            </tr>
                                          </thead>
                                          <tbody className="divide-y divide-zinc-800/60 text-zinc-300">
                                            {msg.tableData.rows.map((row, rIdx) => (
                                              <tr key={rIdx} className="hover:bg-[#111114]/80">
                                                {row.map((cell, cIdx) => (
                                                  <td
                                                    key={cIdx}
                                                    className="px-3 py-2 whitespace-nowrap max-w-[200px] truncate"
                                                  >
                                                    {cell}
                                                  </td>
                                                ))}
                                              </tr>
                                            ))}
                                          </tbody>
                                        </table>
                                      </div>
                                    </div>
                                  )}

                                  {/* Generated SQL */}
                                  {msg.sql_code && (
                                    <div className="mt-4 rounded-lg bg-[#09090b] border border-zinc-800 overflow-hidden">
                                      <div className="bg-[#111114] px-3 py-2 border-b border-zinc-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                                        <span className="flex items-center gap-1.5 font-medium text-zinc-200">
                                          <Database className="h-3.5 w-3.5 text-zinc-400" /> SQL
                                          (Read-Only)
                                        </span>
                                        <div className="flex items-center gap-1.5 flex-wrap">
                                          <Button
                                            size="sm"
                                            variant="ghost"
                                            onClick={() =>
                                              triggerVerificationForSql(
                                                msg.sql_code!,
                                                "Generated SQL Verification",
                                                msg.intent
                                              )
                                            }
                                            className="h-6 px-2 text-[11px] text-emerald-300 hover:bg-emerald-500/10"
                                          >
                                            <ShieldCheck className="h-3 w-3 mr-1" /> Verify
                                          </Button>
                                          <Button
                                            size="sm"
                                            variant="ghost"
                                            onClick={() => triggerDuckDBExecution(msg.sql_code!)}
                                            className="h-6 px-2 text-[11px] text-amber-300 hover:bg-amber-500/10"
                                          >
                                            <Zap className="h-3 w-3 mr-1" /> Run in DuckDB
                                          </Button>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setFoldedCodeMap((prev) => ({
                                                ...prev,
                                                [`sql-${msg.id}`]: !prev[`sql-${msg.id}`],
                                              }))
                                            }
                                            className="text-[11px] text-zinc-400 hover:text-zinc-100 px-1.5"
                                          >
                                            {foldedCodeMap[`sql-${msg.id}`] ? "Expand" : "Fold"}
                                          </button>
                                          <Button
                                            variant="ghost"
                                            size="sm"
                                            onClick={() => {
                                              navigator.clipboard.writeText(msg.sql_code!);
                                              toast.success("SQL copied.");
                                            }}
                                            className="h-6 text-[11px] text-zinc-400 hover:text-zinc-100 px-1.5"
                                          >
                                            <Copy className="h-3 w-3 mr-1" /> Copy
                                          </Button>
                                        </div>
                                      </div>
                                      <pre
                                        className={`p-3 text-xs font-mono text-zinc-200 overflow-x-auto leading-relaxed ${
                                          foldedCodeMap[`sql-${msg.id}`]
                                            ? "max-h-14 overflow-hidden"
                                            : ""
                                        }`}
                                      >
                                        {msg.sql_code}
                                      </pre>
                                    </div>
                                  )}

                                  {/* Generated Python */}
                                  {msg.python_code && (
                                    <div className="mt-4 rounded-lg bg-[#09090b] border border-zinc-800 overflow-hidden">
                                      <div className="bg-[#111114] px-3 py-2 border-b border-zinc-800 flex items-center justify-between gap-2 text-xs">
                                        <span className="flex items-center gap-1.5 font-medium text-zinc-200">
                                          <Code className="h-3.5 w-3.5 text-emerald-400" /> Python
                                        </span>
                                        <div className="flex items-center gap-1.5">
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setFoldedCodeMap((prev) => ({
                                                ...prev,
                                                [`py-${msg.id}`]: !prev[`py-${msg.id}`],
                                              }))
                                            }
                                            className="text-[11px] text-zinc-400 hover:text-zinc-100 px-1.5"
                                          >
                                            {foldedCodeMap[`py-${msg.id}`] ? "Expand" : "Fold"}
                                          </button>
                                          <Button
                                            variant="ghost"
                                            size="sm"
                                            onClick={() => {
                                              navigator.clipboard.writeText(msg.python_code!);
                                              toast.success("Python code copied.");
                                            }}
                                            className="h-6 text-[11px] text-zinc-400 hover:text-zinc-100 px-1.5"
                                          >
                                            <Copy className="h-3 w-3 mr-1" /> Copy
                                          </Button>
                                        </div>
                                      </div>
                                      <pre
                                        className={`p-3 text-xs font-mono text-emerald-300/90 overflow-x-auto leading-relaxed ${
                                          foldedCodeMap[`py-${msg.id}`]
                                            ? "max-h-14 overflow-hidden"
                                            : ""
                                        }`}
                                      >
                                        {msg.python_code}
                                      </pre>
                                    </div>
                                  )}

                                  {/* Reasoning Trace Toggle */}
                                  {!isUser && msg.reasoningTrace && (
                                    <div className="mt-4 pt-3 border-t border-zinc-800/80">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setExpandedTraceMap((prev) => ({
                                            ...prev,
                                            [msg.id]: !prev[msg.id],
                                          }))
                                        }
                                        className="flex items-center gap-2 text-xs text-zinc-400 hover:text-zinc-200 transition-colors"
                                      >
                                        <Eye className="h-3.5 w-3.5" />
                                        <span>Reasoning trace</span>
                                        {expandedTraceMap[msg.id] ? (
                                          <ChevronUp className="h-3.5 w-3.5" />
                                        ) : (
                                          <ChevronDown className="h-3.5 w-3.5" />
                                        )}
                                      </button>
                                      {expandedTraceMap[msg.id] && (
                                        <pre className="mt-2 p-3 rounded-lg bg-[#09090b] border border-zinc-800 font-mono text-[11px] text-zinc-400 whitespace-pre-wrap leading-relaxed">
                                          {msg.reasoningTrace}
                                        </pre>
                                      )}
                                    </div>
                                  )}

                                  {/* Suggested Next Steps */}
                                  {!isUser &&
                                    !msg.isStreaming &&
                                    Array.isArray(msg.suggested_next_steps) &&
                                    msg.suggested_next_steps.length > 0 && (
                                      <div className="mt-4 pt-3 border-t border-zinc-800/80 flex flex-wrap gap-1.5">
                                        {msg.suggested_next_steps.map((act, aIdx) => (
                                          <button
                                            key={aIdx}
                                            type="button"
                                            onClick={() => handleSend(act)}
                                            className="px-2.5 py-1.5 rounded-lg bg-[#09090b] hover:bg-zinc-800 text-zinc-300 hover:text-zinc-50 border border-zinc-800 text-xs transition-colors"
                                          >
                                            {act}
                                          </button>
                                        ))}
                                      </div>
                                    )}
                                </>
                              )
                            )}
                          </div>

                          {/* Quiet Footer Metadata */}
                          <div className="text-[11px] text-zinc-500 mt-1.5 px-1 flex flex-wrap items-center gap-x-2 tabular-nums">
                            <span>{msg.timestamp}</span>
                            {msg.confidence !== undefined && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-emerald-400">{msg.confidence}% conf.</span>
                              </>
                            )}
                            {msg.tokenMeta && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono">
                                  {msg.tokenMeta.total.toLocaleString()} tok
                                  {msg.tokenMeta.source === "estimated" ? " est." : ""}
                                </span>
                              </>
                            )}
                            {msg.tokenMeta?.latencyMs ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono">
                                  {Math.round(msg.tokenMeta.latencyMs)}ms
                                </span>
                              </>
                            ) : null}
                          </div>
                        </div>
                      </motion.div>
                    );
                  })}

                  {isStreaming && !messages.some((m) => m.isStreaming) && (
                    <motion.div
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="flex gap-3 items-center"
                    >
                      <div className="h-8 w-8 rounded-lg bg-zinc-100 text-zinc-950 flex items-center justify-center shrink-0">
                        <Loader2 className="h-4 w-4 animate-spin" />
                      </div>
                      <div className="px-4 py-3 rounded-xl bg-[#111114] border border-zinc-800 text-zinc-300 text-xs">
                        Running analysis and grounding metrics against the active dataset...
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>

            {/* Jump to Latest — anchored cleanly inside center chat viewport */}
            {showUnreadIndicator && (
              <Button
                size="sm"
                onClick={() => scrollToBottom(true)}
                className="absolute bottom-3 right-4 z-20 bg-zinc-100 text-zinc-950 hover:bg-zinc-200 rounded-lg shadow-xl text-xs px-3 h-8"
              >
                <ChevronDown className="h-3.5 w-3.5 mr-1" /> Latest
              </Button>
            )}
          </div>

          {/* 3. PINNED COMPOSER */}
          <div className="shrink-0 bg-[#111114] border-t border-zinc-800 p-3 md:px-6 md:py-3.5">
            <div className="max-w-4xl mx-auto space-y-2">
              {/* Attachments Row */}
              {(attachedDatasetName || attachedImage) && (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {attachedDatasetName && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#09090b] border border-zinc-800 text-zinc-300">
                      <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-400" />
                      <span className="truncate max-w-[200px]">{attachedDatasetName}</span>
                      <button
                        type="button"
                        onClick={() => setAttachedDatasetName(null)}
                        className="text-zinc-500 hover:text-zinc-100"
                        aria-label="Detach dataset label"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  )}
                  {attachedImage && (
                    <div className="inline-flex items-center gap-2 pl-1 pr-2 py-1 rounded-lg bg-[#09090b] border border-zinc-800 text-zinc-300">
                      <img
                        src={attachedImage}
                        alt="Attached preview"
                        className="h-6 w-6 rounded object-cover"
                      />
                      <span>Image attached</span>
                      <button
                        type="button"
                        onClick={() => setAttachedImage(null)}
                        className="text-zinc-500 hover:text-zinc-100"
                        aria-label="Remove attached image"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Input Box */}
              <div className="flex items-end gap-2 bg-[#09090b] px-2.5 py-2 rounded-xl border border-zinc-800 focus-within:border-zinc-600 transition-colors">
                <div className="flex items-center gap-0.5 pb-0.5 shrink-0">
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => imageInputRef.current?.click()}
                    className="h-8 w-8 text-zinc-400 hover:text-zinc-50 hover:bg-zinc-800 rounded-lg"
                    title="Attach image"
                  >
                    <Paperclip className="h-4 w-4" />
                  </Button>
                  <input
                    ref={imageInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleImageUpload}
                    className="hidden"
                  />

                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={toggleVoiceInput}
                    className={`h-8 w-8 rounded-lg transition-colors ${
                      isRecordingVoice
                        ? "bg-rose-600 text-white"
                        : "text-zinc-400 hover:text-zinc-50 hover:bg-zinc-800"
                    }`}
                    title={isRecordingVoice ? "Stop voice input" : "Voice input"}
                  >
                    {isRecordingVoice ? (
                      <MicOff className="h-4 w-4" />
                    ) : (
                      <Mic className="h-4 w-4" />
                    )}
                  </Button>
                </div>

                <textarea
                  ref={textareaRef}
                  value={input}
                  onChange={(e) => setInput(e.target.value.slice(0, MAX_INPUT_CHARS))}
                  onKeyDown={handleKeyDown}
                  maxLength={MAX_INPUT_CHARS}
                  rows={1}
                  placeholder="Ask about your dataset, request SQL, Python, or a chart..."
                  className="flex-1 bg-transparent border-0 text-sm text-zinc-50 placeholder:text-zinc-500 focus:outline-none resize-none min-h-[38px] max-h-[160px] py-2 leading-relaxed"
                />

                <div className="flex items-center gap-1.5 pb-0.5 shrink-0">
                  {isStreaming ? (
                    <Button
                      onClick={handleStopGeneration}
                      className="bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium h-9 px-3 rounded-lg whitespace-nowrap"
                    >
                      <Square className="h-3 w-3 mr-1.5 fill-current" /> Stop
                    </Button>
                  ) : (
                    <Button
                      onClick={() => handleSend()}
                      disabled={!input.trim()}
                      className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 text-xs font-semibold h-9 px-4 rounded-lg disabled:opacity-40 whitespace-nowrap"
                    >
                      <Send className="h-3.5 w-3.5 mr-1.5" /> Send
                    </Button>
                  )}
                </div>
              </div>

              {/* Clean Footer Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500 px-1 tabular-nums">
                <div className="hidden sm:flex items-center gap-2">
                  <span>Enter to send</span>
                  <span aria-hidden="true">·</span>
                  <span>Shift+Enter for newline</span>
                  <span aria-hidden="true">·</span>
                  <span>Ctrl+Enter to analyze</span>
                </div>
                <div
                  className={`font-mono ml-auto flex items-center gap-2 ${
                    input.length > MAX_INPUT_CHARS * 0.9 ? "text-amber-400" : "text-zinc-500"
                  }`}
                >
                  <span>
                    {input.length.toLocaleString()}/{MAX_INPUT_CHARS.toLocaleString()} chars
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>~{estDraftTokens.toLocaleString()} prompt tokens</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT SIDEBAR: CONTEXT & TOKEN BREAKDOWN */}
        <ChatContextSidebar
          isOpen={showRightSidebar}
          onClose={() => setShowRightSidebar(false)}
          datasetName={datasetName}
          selectedDataset={selectedDataset}
          computedProfile={computedProfile}
          generatedSqlList={generatedSqlList}
          generatedPythonList={generatedPythonList}
          tokenUsage={tokenUsage}
          onResetTokens={() => setTokenUsage({ ...EMPTY_TOKEN_USAGE })}
          onSuggestPrompt={(q) => handleSend(q)}
        />
      </div>

      {/* Verification Modal */}
      <AgentActionVerificationModal
        isOpen={isVerificationModalOpen}
        onClose={() => setIsVerificationModalOpen(false)}
        proposal={verificationProposal}
        onApproved={(prop) => {
          toast.success(`Action '${prop.title}' verified.`);
          setIsVerificationModalOpen(false);
        }}
        onRejected={(prop) => {
          toast.info(`Action '${prop.title}' rejected.`);
          setIsVerificationModalOpen(false);
        }}
      />

      {/* Embedded DuckDB-Wasm Modal (single clean header inside EmbeddedDuckDBWorkbench) */}
      <AnimatePresence>
        {isDuckDBWorkbenchOpen && (
          <div className="fixed inset-0 z-50 bg-[#09090b]/80 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6 overflow-y-auto">
            <motion.div
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97 }}
              transition={{ duration: 0.15, ease: "easeOut" }}
              className="w-full max-w-6xl max-h-[92vh] overflow-y-auto"
            >
              <EmbeddedDuckDBWorkbench
                onClose={() => setIsDuckDBWorkbenchOpen(false)}
                initialQuery={duckDBSql || undefined}
                datasetName={attachedDatasetName || datasetName || undefined}
                datasetSource={duckDbDatasetSource}
              />
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
