import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowLeft,
  Bot,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileCode2,
  GitPullRequest,
  KeyRound,
  ListTodo,
  LogIn,
  LogOut,
  MessageSquare,
  Play,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  BOOTSTRAPPED_OWNER_EMAIL,
  db,
  handleFirestoreError,
  logoutUser,
  OperationType,
  signInWithGoogle,
} from '../firebase';
import {
  AGENT_PROVIDERS,
  AGENT_REPO_SLUG,
  AGENT_SELECTED_PROVIDER_KEY,
  clearAgentApiKeys,
  loadAgentApiKeys,
  SAFE_TARGET_FILES,
  saveAgentApiKeys,
  sendAgentChatWithFallback,
  type AgentChatMessage,
} from '../utils/agentApi';
import {
  clampString,
  type AgentApiKeys,
  type AgentInstruction,
  type AgentLog,
  type AgentPriority,
  type Language,
} from '../types';

type ConsoleTab = 'activity' | 'queue' | 'chat' | 'keys';

interface AgentConsoleProps {
  lang: Language;
  onToggleLang: (lang: Language) => void;
  authReady: boolean;
  user: User | null;
  onBackToShop: () => void;
}

const GITHUB_ACTIONS_URL = `https://github.com/${AGENT_REPO_SLUG}/actions/workflows/ai-agent.yml`;
const GITHUB_PRS_URL = `https://github.com/${AGENT_REPO_SLUG}/pulls`;
const GITHUB_INSTRUCTIONS_URL = `https://github.com/${AGENT_REPO_SLUG}/blob/main/agent/instructions.json`;

function formatShortTimestamp(iso: string): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function statusBadgeStyle(status: AgentLog['status']): string {
  switch (status) {
    case 'success':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'error':
      return 'bg-rose-50 text-rose-700 border-rose-200';
    case 'skipped':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
}

function priorityBadgeStyle(priority: AgentPriority): string {
  switch (priority) {
    case 'high':
      return 'bg-rose-100 text-rose-700 border-rose-200';
    case 'medium':
      return 'bg-amber-100 text-amber-800 border-amber-200';
    default:
      return 'bg-slate-100 text-slate-600 border-slate-200';
  }
}

export const AgentConsole: React.FC<AgentConsoleProps> = ({
  lang,
  onToggleLang,
  authReady,
  user,
  onBackToShop,
}) => {
  const [checkingAccess, setCheckingAccess] = useState(true);
  const [hasAccess, setHasAccess] = useState(false);
  const [activeTab, setActiveTab] = useState<ConsoleTab>('activity');

  const [logs, setLogs] = useState<AgentLog[]>([]);
  const [instructions, setInstructions] = useState<AgentInstruction[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);

  // Queue form state
  const [newTitle, setNewTitle] = useState('');
  const [newInstruction, setNewInstruction] = useState('');
  const [newTargetFile, setNewTargetFile] = useState('');
  const [newPriority, setNewPriority] = useState<AgentPriority>('medium');
  const [queueFilter, setQueueFilter] = useState<'pending' | 'completed' | 'all'>('pending');
  const [savingTask, setSavingTask] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);

  // API keys (strictly localStorage only — never sent to Firestore or hardcoded)
  const [apiKeys, setApiKeys] = useState<AgentApiKeys>(() => loadAgentApiKeys());
  const [showKeyMap, setShowKeyMap] = useState<Record<string, boolean>>({});
  const [selectedProvider, setSelectedProvider] = useState<string>(() => {
    try {
      return localStorage.getItem(AGENT_SELECTED_PROVIDER_KEY) || 'auto';
    } catch {
      return 'auto';
    }
  });

  // Live Chat state
  const [chatInput, setChatInput] = useState('');
  const [chatSending, setChatSending] = useState(false);
  const [chatMessages, setChatMessages] = useState<AgentChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content:
        'AsfiTelecom AI Advisor ready. Ask me for UI/UX, SEO, accessibility, or performance ideas — and tap "Queue Task" on any message to save it for the daily upgrade run.',
      timestamp: new Date().toISOString(),
      provider: 'system',
      model: 'local',
    },
  ]);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const flashNotice = useCallback((type: 'ok' | 'err', text: string) => {
    setNotice({ type, text });
    window.setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 3500);
  }, []);

  // Verify owner or explicit admin doc in Firestore (excludes low-privilege staffInvites)
  useEffect(() => {
    let active = true;
    const verifyAccess = async () => {
      if (!authReady) return;
      if (!user || !user.emailVerified) {
        if (active) {
          setHasAccess(false);
          setCheckingAccess(false);
        }
        return;
      }
      if (user.email === BOOTSTRAPPED_OWNER_EMAIL) {
        if (active) {
          setHasAccess(true);
          setCheckingAccess(false);
        }
        return;
      }
      try {
        const snap = await getDoc(doc(db, 'admins', user.uid));
        if (active) {
          setHasAccess(snap.exists());
          setCheckingAccess(false);
        }
      } catch {
        if (active) {
          setHasAccess(false);
          setCheckingAccess(false);
        }
      }
    };
    setCheckingAccess(true);
    void verifyAccess();
    return () => {
      active = false;
    };
  }, [authReady, user]);

  const loadConsoleData = useCallback(async () => {
    if (!hasAccess) return;
    setLoadingData(true);
    try {
      // 1. Fetch static GitHub Pages logs file
      let staticLogs: AgentLog[] = [];
      try {
        const resp = await fetch(`${import.meta.env.BASE_URL}agent-logs.json?t=${Date.now()}`, {
          cache: 'no-store',
        });
        if (resp.ok) {
          const parsed = (await resp.json()) as AgentLog[];
          if (Array.isArray(parsed)) {
            staticLogs = parsed.map((entry, idx) => ({
              ...entry,
              id: entry.id || `static-${idx}`,
              source: 'static' as const,
            }));
          }
        }
      } catch {
        // static log file optional
      }

      // 2. Fetch Firestore logs & instruction queue in parallel
      let firestoreLogs: AgentLog[] = [];
      try {
        const logSnap = await getDocs(
          query(collection(db, 'agent_logs'), orderBy('createdAt', 'desc'), limit(60))
        );
        firestoreLogs = logSnap.docs.map((d) => ({
          ...(d.data() as Omit<AgentLog, 'id'>),
          id: d.id,
          source: 'firestore' as const,
        }));
      } catch (err) {
        console.warn('Could not load Firestore agent_logs (rules may not be deployed yet):', err);
      }

      try {
        const instSnap = await getDocs(
          query(collection(db, 'agent_instructions'), orderBy('createdAt', 'desc'), limit(100))
        );
        const list: AgentInstruction[] = instSnap.docs.map((d) => ({
          ...(d.data() as Omit<AgentInstruction, 'id'>),
          id: d.id,
        }));
        setInstructions(list);
      } catch (err) {
        console.warn(
          'Could not load Firestore agent_instructions (rules may not be deployed yet):',
          err
        );
      }

      // Merge & deduplicate logs by id, newest timestamp first
      const seen = new Set<string>();
      const merged: AgentLog[] = [];
      for (const item of [...firestoreLogs, ...staticLogs]) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        merged.push(item);
      }
      merged.sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
      setLogs(merged);
    } finally {
      setLoadingData(false);
    }
  }, [hasAccess]);

  useEffect(() => {
    if (hasAccess) {
      void loadConsoleData();
    }
  }, [hasAccess, loadConsoleData]);

  useEffect(() => {
    if (activeTab === 'chat') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [chatMessages, activeTab]);

  const pendingCount = useMemo(
    () => instructions.filter((i) => i.status === 'pending').length,
    [instructions]
  );

  const configuredKeyCount = useMemo(
    () => Object.values(apiKeys).filter((v) => v.trim().length > 0).length,
    [apiKeys]
  );

  const filteredInstructions = useMemo(() => {
    const rank: Record<AgentPriority, number> = { high: 0, medium: 1, low: 2 };
    return instructions
      .filter((item) => (queueFilter === 'all' ? true : item.status === queueFilter))
      .sort((a, b) => {
        if (a.status !== b.status) return a.status === 'pending' ? -1 : 1;
        return rank[a.priority] - rank[b.priority];
      });
  }, [instructions, queueFilter]);

  const lastLog = logs[0] || null;

  const createInstruction = useCallback(
    async (payload: {
      title: string;
      instruction: string;
      targetFile: string;
      priority: AgentPriority;
      source: 'console' | 'chat';
    }) => {
      if (!user?.email) return false;
      const cleanTitle = clampString(payload.title.trim(), 120);
      const cleanBody = clampString(payload.instruction.trim(), 1200);
      const cleanTarget = clampString(payload.targetFile.trim(), 200);
      if (!cleanTitle || !cleanBody) {
        flashNotice('err', 'Please enter both a title and instruction.');
        return false;
      }

      setSavingTask(true);
      try {
        await addDoc(collection(db, 'agent_instructions'), {
          title: cleanTitle,
          instruction: cleanBody,
          targetFile: cleanTarget,
          priority: payload.priority,
          status: 'pending',
          source: payload.source,
          createdByEmail: clampString(user.email, 160),
          completedAt: '',
          summary: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        flashNotice('ok', 'Task queued in Firestore.');
        await loadConsoleData();
        return true;
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.CREATE, 'agent_instructions');
        } catch {
          flashNotice(
            'err',
            'Could not save to Firestore. Ensure updated Firestore rules are deployed.'
          );
        }
        return false;
      } finally {
        setSavingTask(false);
      }
    },
    [user, flashNotice, loadConsoleData]
  );

  const handleQueueSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await createInstruction({
      title: newTitle,
      instruction: newInstruction,
      targetFile: newTargetFile,
      priority: newPriority,
      source: 'console',
    });
    if (ok) {
      setNewTitle('');
      setNewInstruction('');
      setNewTargetFile('');
      setNewPriority('medium');
    }
  };

  const handleCyclePriority = async (item: AgentInstruction) => {
    const order: AgentPriority[] = ['high', 'medium', 'low'];
    const nextPriority = order[(order.indexOf(item.priority) + 1) % order.length];
    try {
      await updateDoc(doc(db, 'agent_instructions', item.id), {
        priority: nextPriority,
        updatedAt: serverTimestamp(),
      });
      setInstructions((prev) =>
        prev.map((row) => (row.id === item.id ? { ...row, priority: nextPriority } : row))
      );
      flashNotice('ok', `Priority set to ${nextPriority.toUpperCase()}.`);
    } catch {
      flashNotice('err', 'Failed to update priority.');
    }
  };

  const handleToggleInstructionStatus = async (item: AgentInstruction) => {
    const nextStatus = item.status === 'pending' ? 'completed' : 'pending';
    const completedAt = nextStatus === 'completed' ? new Date().toISOString() : '';
    try {
      await updateDoc(doc(db, 'agent_instructions', item.id), {
        status: nextStatus,
        completedAt,
        updatedAt: serverTimestamp(),
      });
      setInstructions((prev) =>
        prev.map((row) =>
          row.id === item.id ? { ...row, status: nextStatus, completedAt } : row
        )
      );
      flashNotice('ok', nextStatus === 'completed' ? 'Marked completed.' : 'Reopened task.');
    } catch {
      flashNotice('err', 'Failed to update status.');
    }
  };

  const handleDeleteInstruction = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'agent_instructions', id));
      setInstructions((prev) => prev.filter((row) => row.id !== id));
      flashNotice('ok', 'Instruction deleted.');
    } catch {
      flashNotice('err', 'Failed to delete instruction.');
    }
  };

  const exportInstructionsJson = useMemo(() => {
    const formatted = instructions.map((item) => ({
      id: item.id,
      title: item.title,
      instruction: item.instruction,
      targetFile: item.targetFile,
      priority: item.priority,
      status: item.status,
      source: item.source,
      createdAt:
        item.createdAt && typeof (item.createdAt as { toDate?: () => Date }).toDate === 'function'
          ? (item.createdAt as { toDate: () => Date }).toDate().toISOString()
          : new Date().toISOString(),
    }));
    return JSON.stringify(formatted, null, 2);
  }, [instructions]);

  const handleCopyInstructionsJson = async () => {
    try {
      await navigator.clipboard.writeText(exportInstructionsJson);
      setCopiedJson(true);
      flashNotice('ok', 'Copied instructions JSON for agent/instructions.json.');
      window.setTimeout(() => setCopiedJson(false), 2000);
    } catch {
      flashNotice('err', 'Clipboard access denied.');
    }
  };

  const handleDownloadInstructionsJson = () => {
    const blob = new Blob([exportInstructionsJson + '\n'], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'instructions.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    flashNotice('ok', 'Downloaded instructions.json.');
  };

  const handleSaveKeys = () => {
    saveAgentApiKeys(apiKeys);
    flashNotice('ok', 'API keys saved locally in this browser only.');
  };

  const handleClearKeys = () => {
    clearAgentApiKeys();
    setApiKeys({ gemini: '', groq: '', openrouter: '', mistral: '' });
    flashNotice('ok', 'Cleared all saved API keys from this browser.');
  };

  const handleProviderSelectionChange = (value: string) => {
    setSelectedProvider(value);
    try {
      localStorage.setItem(AGENT_SELECTED_PROVIDER_KEY, value);
    } catch {
      // ignore storage errors
    }
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const prompt = chatInput.trim();
    if (!prompt || chatSending) return;

    const userMsg: AgentChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: prompt,
      timestamp: new Date().toISOString(),
    };
    const nextHistory = [...chatMessages, userMsg];
    setChatMessages(nextHistory);
    setChatInput('');
    setChatSending(true);

    try {
      const result = await sendAgentChatWithFallback({
        keys: apiKeys,
        messages: nextHistory,
        selection: selectedProvider,
      });
      setChatMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: result.reply,
          timestamp: new Date().toISOString(),
          provider: result.provider,
          model: result.model,
          attempts: result.attempts,
        },
      ]);
    } catch (err) {
      setChatMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          content: err instanceof Error ? err.message : 'Unable to reach AI provider.',
          timestamp: new Date().toISOString(),
          isError: true,
        },
      ]);
    } finally {
      setChatSending(false);
    }
  };

  const handleQueueFromMessage = async (msg: AgentChatMessage) => {
    const firstLine = msg.content.split('\n')[0].replace(/^#+\s*/, '').replace(/^\*+|\*+$/g, '').trim();
    const title = clampString(firstLine || 'Chat upgrade idea', 90);
    const ok = await createInstruction({
      title,
      instruction: clampString(msg.content, 1150),
      targetFile: '',
      priority: 'medium',
      source: 'chat',
    });
    if (ok) {
      setActiveTab('queue');
    }
  };

  // --- Shared Minimal Console Header ---
  const consoleHeader = (
    <header className="sticky top-0 z-40 bg-[#0B1F3A] text-white border-b border-[#132B4D]">
      <div className="max-w-5xl mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#EAB308] text-[#0B1F3A] flex items-center justify-center shrink-0">
            <Bot className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold leading-tight truncate">
              Agent Command Center
            </p>
            <p className="text-[10px] text-slate-300 font-mono-num leading-tight truncate">
              AsfiTelecom · Private Console
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden sm:flex items-center gap-0.5 p-0.5 bg-[#132B4D] rounded-md">
            <button
              type="button"
              onClick={() => onToggleLang('bn')}
              className={`px-2 py-0.5 text-[11px] font-semibold rounded cursor-pointer ${
                lang === 'bn' ? 'bg-[#EAB308] text-[#0B1F3A]' : 'text-slate-300'
              }`}
            >
              বাংলা
            </button>
            <button
              type="button"
              onClick={() => onToggleLang('en')}
              className={`px-2 py-0.5 text-[11px] font-semibold rounded cursor-pointer ${
                lang === 'en' ? 'bg-[#EAB308] text-[#0B1F3A]' : 'text-slate-300'
              }`}
            >
              EN
            </button>
          </div>
          <button
            type="button"
            onClick={onBackToShop}
            className="btn-tactile inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#0B1F3A] bg-[#EAB308] hover:bg-[#CA8A04] rounded-lg cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Back to Shop</span>
          </button>
        </div>
      </div>
    </header>
  );

  // --- Auth Gate Loading ---
  if (!authReady || checkingAccess) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
        {consoleHeader}
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="flex items-center gap-3 text-sm font-medium text-slate-600">
            <RefreshCw className="w-4 h-4 animate-spin text-[#0B1F3A]" />
            <span>Verifying owner access…</span>
          </div>
        </div>
      </div>
    );
  }

  // --- Auth Gate: Not Signed In ---
  if (!user) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
        {consoleHeader}
        <div className="flex-1 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-sm text-center space-y-5">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-[#0B1F3A] text-[#EAB308] flex items-center justify-center">
              <ShieldCheck className="w-7 h-7" />
            </div>
            <div className="space-y-1.5">
              <h1 className="text-xl font-bold text-[#0B1F3A]">Owner Authentication Required</h1>
              <p className="text-sm text-slate-600">
                Sign in with the authorized AsfiTelecom owner or admin Google account to open the
                private AI Agent Command Center.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              className="btn-tactile w-full inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-bold text-[#0B1F3A] bg-[#EAB308] hover:bg-[#CA8A04] rounded-xl cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              <span>Sign in with Google</span>
            </button>
            <button
              type="button"
              onClick={onBackToShop}
              className="text-xs font-semibold text-slate-500 hover:text-[#0B1F3A] cursor-pointer"
            >
              Return to public storefront
            </button>
          </div>
        </div>
      </div>
    );
  }

  // --- Auth Gate: Signed In Without Owner/Admin Access ---
  if (!hasAccess) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
        {consoleHeader}
        <div className="flex-1 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white border border-rose-200 rounded-2xl p-6 sm:p-8 shadow-sm text-center space-y-5">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center">
              <ShieldAlert className="w-7 h-7" />
            </div>
            <div className="space-y-1.5">
              <h1 className="text-xl font-bold text-[#0B1F3A]">Access Restricted</h1>
              <p className="text-sm text-slate-600">
                Signed in as <strong className="text-[#0B1F3A]">{user.email}</strong>, which does
                not have owner/admin privileges for this console.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                onClick={() => void logoutUser()}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>Sign Out</span>
              </button>
              <button
                type="button"
                onClick={onBackToShop}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-bold text-white bg-[#0B1F3A] hover:bg-[#132B4D] rounded-xl cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back to Shop</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // --- Authenticated Command Center ---
  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col pb-20 lg:pb-10">
      {consoleHeader}

      <main className="max-w-5xl w-full mx-auto px-3 sm:px-6 py-5 space-y-5 flex-1">
        {/* Inline Toast Notice */}
        {notice && (
          <div
            role="status"
            className={`px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 border ${
              notice.type === 'ok'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-rose-50 text-rose-800 border-rose-200'
            }`}
          >
            {notice.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{notice.text}</span>
          </div>
        )}

        {/* Quick Status Cards */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white border border-slate-200 rounded-xl p-3.5">
            <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
              Agent Status
            </p>
            <div className="mt-1.5 flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0" />
              <span className="text-base font-bold text-[#0B1F3A]">Idle · Ready</span>
            </div>
            <p className="mt-1 text-[11px] text-slate-500 font-mono-num">Daily 06:00 UTC</p>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-3.5">
            <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
              Last Run
            </p>
            <p className="mt-1.5 text-sm font-bold text-[#0B1F3A] font-mono-num truncate">
              {lastLog ? formatShortTimestamp(lastLog.timestamp) : 'Never'}
            </p>
            <p className="mt-1 text-[11px] text-slate-500 truncate">
              {lastLog ? `${lastLog.provider} · ${lastLog.status}` : 'No logs yet'}
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-3.5">
            <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
              Pending Tasks
            </p>
            <p className="mt-1.5 text-xl font-bold text-[#0B1F3A] font-mono-num">
              {pendingCount}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">In Firestore queue</p>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-3.5">
            <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
              Browser Keys
            </p>
            <p className="mt-1.5 text-xl font-bold text-[#0B1F3A] font-mono-num">
              {configuredKeyCount}/4
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">Saved locally only</p>
          </div>
        </section>

        {/* One-Tap GitHub Quick Actions */}
        <section className="flex flex-wrap items-center gap-2">
          <a
            href={GITHUB_ACTIONS_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-tactile inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-[#0B1F3A] bg-[#EAB308] hover:bg-[#CA8A04] rounded-lg"
          >
            <Play className="w-3.5 h-3.5" />
            <span>Run Workflow</span>
            <ExternalLink className="w-3 h-3 opacity-70" />
          </a>
          <a
            href={GITHUB_PRS_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-tactile inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0B1F3A] hover:bg-[#132B4D] rounded-lg"
          >
            <GitPullRequest className="w-3.5 h-3.5 text-[#EAB308]" />
            <span>Pull Requests</span>
            <ExternalLink className="w-3 h-3 opacity-70" />
          </a>
          <a
            href={GITHUB_INSTRUCTIONS_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
          >
            <FileCode2 className="w-3.5 h-3.5" />
            <span>agent/instructions.json</span>
          </a>
          <button
            type="button"
            onClick={() => void loadConsoleData()}
            disabled={loadingData}
            className="ml-auto inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </section>

        {/* Desktop Tab Bar */}
        <div className="hidden lg:flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-xl w-fit">
          {(
            [
              { id: 'activity', label: 'Activity Log', icon: Clock },
              { id: 'queue', label: `Queue (${pendingCount})`, icon: ListTodo },
              { id: 'chat', label: 'Live AI Chat', icon: MessageSquare },
              { id: 'keys', label: `API Keys (${configuredKeyCount}/4)`, icon: KeyRound },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-lg cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#0B1F3A] text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-[#0B1F3A]'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#EAB308]' : ''}`} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* TAB 1: ACTIVITY LOG */}
        {activeTab === 'activity' && (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-[#0B1F3A]">Upgrade Timeline</h2>
              <span className="text-xs text-slate-500 font-mono-num">
                {logs.length} {logs.length === 1 ? 'entry' : 'entries'}
              </span>
            </div>

            {logs.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-500">
                No agent runs recorded yet. Trigger the GitHub Actions workflow above to run your
                first autonomous upgrade.
              </div>
            ) : (
              <div className="space-y-2.5">
                {logs.map((entry) => {
                  const expanded = expandedLogId === entry.id;
                  return (
                    <article
                      key={entry.id}
                      className="bg-white border border-slate-200 rounded-xl p-4 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`px-2 py-0.5 text-[10px] font-bold uppercase border rounded-md ${statusBadgeStyle(
                              entry.status
                            )}`}
                          >
                            {entry.status}
                          </span>
                          <span className="px-2 py-0.5 text-[10px] font-semibold uppercase bg-slate-100 text-slate-600 rounded-md">
                            {entry.mode}
                          </span>
                          <span className="px-2 py-0.5 text-[10px] font-mono-num bg-[#0B1F3A]/5 text-[#0B1F3A] rounded-md">
                            {entry.provider} / {entry.model}
                          </span>
                        </div>
                        <span className="text-[11px] font-mono-num text-slate-500">
                          {formatShortTimestamp(entry.timestamp)}
                        </span>
                      </div>

                      <p className="text-sm font-semibold text-[#0B1F3A]">{entry.summary}</p>

                      {entry.fileChanged && (
                        <p className="text-xs font-mono-num text-slate-600 inline-flex items-center gap-1 bg-slate-50 px-2 py-1 rounded-md border border-slate-100">
                          <FileCode2 className="w-3.5 h-3.5 text-[#0B1F3A]" />
                          <span>{entry.fileChanged}</span>
                        </p>
                      )}

                      {entry.reasoning && (
                        <p className="text-xs text-slate-600 leading-relaxed">{entry.reasoning}</p>
                      )}

                      {entry.attempts && entry.attempts.length > 0 && (
                        <div>
                          <button
                            type="button"
                            onClick={() => setExpandedLogId(expanded ? null : entry.id)}
                            className="text-[11px] font-semibold text-[#0B1F3A] hover:underline cursor-pointer"
                          >
                            {expanded
                              ? 'Hide provider trace'
                              : `Show provider trace (${entry.attempts.length})`}
                          </button>
                          {expanded && (
                            <ul className="mt-2 space-y-1 bg-slate-50 border border-slate-100 rounded-lg p-2.5 text-[11px] font-mono-num text-slate-600">
                              {entry.attempts.map((line, i) => (
                                <li key={`${entry.id}-att-${i}`}>• {line}</li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* TAB 2: INSTRUCTIONS QUEUE */}
        {activeTab === 'queue' && (
          <section className="space-y-4">
            <form
              onSubmit={(e) => void handleQueueSubmit(e)}
              className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[#0B1F3A] flex items-center gap-1.5">
                  <Plus className="w-4 h-4 text-[#EAB308]" />
                  <span>Queue Future Instruction</span>
                </h2>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleCopyInstructionsJson()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
                  >
                    {copiedJson ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                    <span>Copy JSON</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadInstructionsJson}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span className="hidden sm:inline">Export</span>
                  </button>
                </div>
              </div>

              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                maxLength={120}
                placeholder="Short title (e.g. Improve mobile product card spacing)"
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
                required
              />

              <textarea
                value={newInstruction}
                onChange={(e) => setNewInstruction(e.target.value)}
                maxLength={1200}
                rows={3}
                placeholder="Describe exactly what the daily AI agent should improve…"
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#EAB308] resize-y"
                required
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <select
                  value={newTargetFile}
                  onChange={(e) => setNewTargetFile(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
                >
                  <option value="">Auto-select target file</option>
                  {SAFE_TARGET_FILES.map((file) => (
                    <option key={file} value={file}>
                      {file}
                    </option>
                  ))}
                </select>

                <select
                  value={newPriority}
                  onChange={(e) => setNewPriority(e.target.value as AgentPriority)}
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
                >
                  <option value="high">High priority</option>
                  <option value="medium">Medium priority</option>
                  <option value="low">Low priority</option>
                </select>
              </div>

              <button
                type="submit"
                disabled={savingTask}
                className="btn-tactile w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-bold text-[#0B1F3A] bg-[#EAB308] hover:bg-[#CA8A04] rounded-lg cursor-pointer disabled:opacity-60"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{savingTask ? 'Saving…' : 'Save Instruction to Queue'}</span>
              </button>
            </form>

            {/* Filter Pills */}
            <div className="flex items-center gap-1.5">
              {(['pending', 'completed', 'all'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setQueueFilter(f)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg capitalize cursor-pointer ${
                    queueFilter === f
                      ? 'bg-[#0B1F3A] text-white'
                      : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>

            {filteredInstructions.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center text-sm text-slate-500">
                No {queueFilter === 'all' ? '' : queueFilter} instructions yet.
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredInstructions.map((item) => (
                  <article
                    key={item.id}
                    className="bg-white border border-slate-200 rounded-xl p-4 space-y-2"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`px-2 py-0.5 text-[10px] font-bold uppercase border rounded-md ${priorityBadgeStyle(
                              item.priority
                            )}`}
                          >
                            {item.priority}
                          </span>
                          <span className="px-2 py-0.5 text-[10px] font-semibold uppercase bg-slate-100 text-slate-600 rounded-md">
                            {item.status}
                          </span>
                          {item.targetFile && (
                            <span className="text-[10px] font-mono-num text-slate-500">
                              {item.targetFile}
                            </span>
                          )}
                        </div>
                        <h3 className="text-sm font-bold text-[#0B1F3A]">{item.title}</h3>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleCyclePriority(item)}
                          title="Cycle priority"
                          className="px-2 py-1 text-[11px] font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
                        >
                          Priority
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleInstructionStatus(item)}
                          title={item.status === 'pending' ? 'Mark complete' : 'Reopen'}
                          className="p-1.5 text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-md cursor-pointer"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteInstruction(item.id)}
                          title="Delete task"
                          className="p-1.5 text-rose-600 bg-rose-50 hover:bg-rose-100 rounded-md cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <p className="text-xs text-slate-600 whitespace-pre-wrap leading-relaxed">
                      {item.instruction}
                    </p>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {/* TAB 3: LIVE AI CHAT */}
        {activeTab === 'chat' && (
          <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col min-h-[460px] max-h-[72vh]">
            <div className="p-3 sm:px-4 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#EAB308]" />
                <span className="text-xs font-bold text-[#0B1F3A]">Live Upgrade Chat</span>
              </div>

              <select
                value={selectedProvider}
                onChange={(e) => handleProviderSelectionChange(e.target.value)}
                aria-label="Select AI provider and model"
                className="px-2.5 py-1.5 text-xs font-semibold bg-white border border-slate-200 rounded-lg text-[#0B1F3A] focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
              >
                <option value="auto">Auto-Fallback (All Saved Keys)</option>
                {AGENT_PROVIDERS.map((p) => (
                  <optgroup key={p.id} label={p.label}>
                    {p.models.map((m) => (
                      <option key={`${p.id}::${m}`} value={`${p.id}::${m}`}>
                        {p.shortLabel} · {m}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>

            {configuredKeyCount === 0 && (
              <div className="px-4 py-2.5 bg-amber-50 border-b border-amber-200 text-xs text-amber-900 flex items-center justify-between gap-2">
                <span>Add at least one free API key to start chatting.</span>
                <button
                  type="button"
                  onClick={() => setActiveTab('keys')}
                  className="font-bold underline cursor-pointer shrink-0"
                >
                  Open Keys
                </button>
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3">
              {chatMessages.map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[90%] sm:max-w-[78%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                        isUser
                          ? 'bg-[#0B1F3A] text-white'
                          : msg.isError
                            ? 'bg-rose-50 text-rose-800 border border-rose-200'
                            : 'bg-slate-100 text-slate-800 border border-slate-200'
                      }`}
                    >
                      {msg.content}
                    </div>
                    <div className="mt-1 flex items-center gap-2 px-1">
                      {msg.provider && msg.model && msg.provider !== 'system' && (
                        <span className="text-[10px] font-mono-num text-slate-500">
                          {msg.provider}/{msg.model}
                        </span>
                      )}
                      {!msg.isError && msg.id !== 'welcome' && (
                        <button
                          type="button"
                          onClick={() => void handleQueueFromMessage(msg)}
                          className="text-[10px] font-bold text-[#0B1F3A] hover:text-[#CA8A04] inline-flex items-center gap-0.5 cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Queue Task</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
              {chatSending && (
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#0B1F3A]" />
                  <span>Thinking with fallback router…</span>
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            <form
              onSubmit={(e) => void handleSendChat(e)}
              className="p-3 border-t border-slate-200 bg-white flex items-center gap-2"
            >
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Ask for a UI, SEO, or Bengali UX upgrade…"
                className="flex-1 px-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
              />
              <button
                type="submit"
                disabled={chatSending || !chatInput.trim()}
                className="btn-tactile inline-flex items-center justify-center w-10 h-10 bg-[#EAB308] hover:bg-[#CA8A04] text-[#0B1F3A] rounded-xl shrink-0 cursor-pointer disabled:opacity-50"
                aria-label="Send message"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </section>
        )}

        {/* TAB 4: LOCAL BROWSER API KEY MANAGER */}
        {activeTab === 'keys' && (
          <section className="space-y-4">
            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="space-y-1">
                <h2 className="text-base font-bold text-[#0B1F3A] flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-[#EAB308]" />
                  <span>Multi-Provider Free API Keys</span>
                </h2>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Keys entered here are saved <strong>only in this browser&apos;s localStorage</strong>{' '}
                  for Live Chat. They are never bundled into the public website or written to
                  Firestore. For the daily automated GitHub Actions agent, add the same keys under{' '}
                  <code className="font-mono-num bg-slate-100 px-1 rounded">
                    GitHub → Settings → Secrets → Actions
                  </code>
                  .
                </p>
              </div>

              <div className="space-y-3">
                {AGENT_PROVIDERS.map((provider) => {
                  const visible = Boolean(showKeyMap[provider.id]);
                  const hasVal = apiKeys[provider.id].trim().length > 0;
                  return (
                    <div
                      key={provider.id}
                      className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-[#0B1F3A]">
                            {provider.label}
                          </span>
                          {hasVal && (
                            <span className="px-1.5 py-0.5 text-[10px] font-bold bg-emerald-100 text-emerald-700 rounded">
                              Configured
                            </span>
                          )}
                        </div>
                        <a
                          href={provider.keyUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[11px] font-semibold text-[#0B1F3A] hover:underline inline-flex items-center gap-1"
                        >
                          <span>Get free key</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>

                      <div className="relative flex items-center">
                        <input
                          type={visible ? 'text' : 'password'}
                          value={apiKeys[provider.id]}
                          onChange={(e) =>
                            setApiKeys((prev) => ({ ...prev, [provider.id]: e.target.value }))
                          }
                          placeholder={provider.keyHint}
                          autoComplete="off"
                          spellCheck={false}
                          className="w-full pl-3 pr-10 py-2 text-xs font-mono-num bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setShowKeyMap((prev) => ({ ...prev, [provider.id]: !prev[provider.id] }))
                          }
                          aria-label={visible ? 'Hide API key' : 'Show API key'}
                          className="absolute right-2.5 p-1 text-slate-400 hover:text-[#0B1F3A] cursor-pointer"
                        >
                          {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                      <p className="text-[10px] font-mono-num text-slate-500">
                        Fallback models: {provider.models.join(' → ')}
                      </p>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleSaveKeys}
                  className="btn-tactile inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#0B1F3A] bg-[#EAB308] hover:bg-[#CA8A04] rounded-lg cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Save Keys Locally</span>
                </button>
                <button
                  type="button"
                  onClick={handleClearKeys}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear All Keys</span>
                </button>
              </div>
            </div>
          </section>
        )}
      </main>

      {/* Mobile Bottom Tab Navigation */}
      <nav
        aria-label="Agent Console Navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 flex items-center justify-around px-1 py-1.5 shadow-[0_-4px_16px_rgba(11,31,58,0.06)]"
      >
        {(
          [
            { id: 'activity', label: 'Activity', icon: Clock },
            { id: 'queue', label: 'Queue', icon: ListTodo },
            { id: 'chat', label: 'Chat', icon: MessageSquare },
            { id: 'keys', label: 'Keys', icon: KeyRound },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex flex-col items-center justify-center gap-0.5 px-3 py-1 rounded-lg text-[10px] font-semibold cursor-pointer ${
                active ? 'text-[#0B1F3A]' : 'text-slate-500'
              }`}
            >
              <Icon className={`w-4 h-4 ${active ? 'text-[#CA8A04]' : ''}`} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
