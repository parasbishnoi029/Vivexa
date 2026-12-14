import { useState, useMemo } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { 
  FolderKanban, Database, BarChart3, Activity, 
  ArrowLeft, Clock, MoreVertical, Edit2, Trash2,
  FileText, Zap, LayoutDashboard, Share2, MessageSquare, ListTodo, Plus, Info, TrendingUp, RefreshCw,
  Wand2, Sparkles, Loader2, Check
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { motion } from "motion/react";
import { supabase, isSupabaseConfigured } from "@/lib/supabase";
import { toast } from "sonner";
import { useAuthStore } from "@/stores/authStore";
import { Badge } from "@/components/ui/badge";
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer } from "recharts";
import { CartesianGrid } from "recharts";
import { Skeleton } from "@/components/ui/skeleton";
import { ShareDialog } from "@/components/ShareDialog";
import {
  fetchWorkspaceProjectById,
  fetchWorkspaceDatasets,
  fetchWorkspaceReports,
  deleteWorkspaceProject,
} from "@/lib/workspaceApi";

export default function ProjectDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user, session } = useAuthStore();
  const [isDeleting, setIsDeleting] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isShareOpen, setIsShareOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isAIRefining, setIsAIRefining] = useState(false);
  const [isUpgrading, setIsUpgrading] = useState(false);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editIndustry, setEditIndustry] = useState("");

  const { data: project, isLoading: isProjectLoading, refetch: refetchProject } = useQuery({
    queryKey: ['project', id],
    queryFn: async () => {
      if (!id) return null;
      const data = await fetchWorkspaceProjectById(id);
      if (data) {
        setEditName(data.name || "");
        setEditDescription(data.description || "");
        setEditIndustry(data.industry || "finance");
      }
      return data;
    },
    enabled: !!id
  });

  const { data: datasets, isLoading: isDatasetsLoading } = useQuery({
    queryKey: ['project-datasets', id],
    queryFn: async () => {
      const all = await fetchWorkspaceDatasets();
      return all.filter((ds: any) => ds.project_id === id);
    },
    enabled: !!id
  });

  const { data: reports, isLoading: isReportsLoading } = useQuery({
    queryKey: ['project-reports', id],
    queryFn: async () => {
      const all = await fetchWorkspaceReports();
      return all.filter((r: any) => !r.project_id || r.project_id === id).slice(0, 10);
    },
    enabled: !!id
  });

  const { data: activities, isLoading: isActivitiesLoading } = useQuery({
    queryKey: ['project-activity', id],
    queryFn: async () => {
      if (!isSupabaseConfigured) return [];
      try {
        const { data, error } = await supabase
          .from('project_activity')
          .select('*')
          .eq('project_id', id)
          .order('created_at', { ascending: false })
          .limit(10);
        if (error) return [];
        return data || [];
      } catch {
        return [];
      }
    },
    enabled: !!id
  });
  
  const { data: aiConversations } = useQuery({
    queryKey: ['project-ai', id],
    queryFn: async () => {
      if (!isSupabaseConfigured || !user?.id) return [];
      try {
        const { data } = await supabase
          .from('ai_conversations')
          .select('*')
          .eq('user_id', user.id)
          .order('updated_at', { ascending: false })
          .limit(5);
        return data || [];
      } catch {
        return [];
      }
    },
    enabled: !!id
  });

  const chartData = useMemo(() => {
    const jsDays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const data = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const dateStr = d.toISOString().split('T')[0];
      const dayName = jsDays[d.getDay()];
      data.push({ name: dayName, dateStr, events: 0 });
    }
    
    if (activities) {
      activities.forEach(act => {
        const dateStr = new Date(act.created_at).toISOString().split('T')[0];
        const dayObj = data.find(d => d.dateStr === dateStr);
        if (dayObj) dayObj.events += 1;
      });
    }
    return data;
  }, [activities]);

  const handleDelete = async () => {
    if (!id) return;
    setIsDeleting(true);
    try {
      await deleteWorkspaceProject(id);
      toast.success('Project deleted successfully');
      setShowDeleteConfirm(false);
      navigate('/workspace/projects');
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete project');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleAIRefine = async () => {
    setIsAIRefining(true);
    const toastId = toast.loading("Free Open-Source LLM is refining project executive summary and milestones...");
    try {
      const res = await fetch(`/api/v1/projects/${id}/refine-ai`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token}`
        }
      });
      const json = await res.json();
      if (json.success) {
        toast.success("AI project refinement completed!", { id: toastId });
        refetchProject();
      } else {
        throw new Error(json.error || "Refinement failed");
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to refine project", { id: toastId });
    } finally {
      setIsAIRefining(false);
    }
  };

  const handleUpgrade = async () => {
    setIsUpgrading(true);
    const toastId = toast.loading("Upgrading project compute tier...");
    try {
      const res = await fetch(`/api/v1/projects/${id}/upgrade`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token}`
        },
        body: JSON.stringify({ requested_tier: 'Enterprise' })
      });
      const json = await res.json();
      if (json.success) {
        toast.success("Project upgraded to Enterprise Vector Cluster!", { id: toastId });
        refetchProject();
      } else {
        throw new Error(json.error || "Upgrade failed");
      }
    } catch (err: any) {
      toast.error(err.message || "Upgrade failed", { id: toastId });
    } finally {
      setIsUpgrading(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!editName.trim()) {
      toast.error("Project name is required.");
      return;
    }
    setIsSavingEdit(true);
    try {
      const res = await fetch(`/api/v1/projects/${id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token}`
        },
        body: JSON.stringify({
          name: editName.trim(),
          description: editDescription.trim(),
          industry: editIndustry
        })
      });
      const json = await res.json();
      if (json.success) {
        toast.success("Project details updated successfully.");
        setIsEditOpen(false);
        refetchProject();
      } else {
        throw new Error(json.error || "Failed to update project");
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to update project");
    } finally {
      setIsSavingEdit(false);
    }
  };

  if (isProjectLoading) {
    return (
      <div className="space-y-6 max-w-6xl mx-auto animate-pulse">
        <div className="bg-[#111114] p-6 rounded-2xl border border-zinc-800/60 backdrop-blur-md flex items-start gap-4">
          <Skeleton className="h-10 w-10 rounded-xl" />
          <div className="space-y-3 flex-1">
            <Skeleton className="h-8 w-1/3" />
            <Skeleton className="h-4 w-2/3" />
            <div className="flex gap-4">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-4 w-24" />
            </div>
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <Card className="bg-[#111114] border-zinc-800/60 p-6 space-y-4">
            <Skeleton className="h-6 w-32" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-full" />
          </Card>
          <Card className="bg-[#111114] border-zinc-800/60 p-6 space-y-4 md:col-span-2">
            <Skeleton className="h-6 w-32" />
            <Skeleton className="h-[200px] w-full rounded-xl" />
          </Card>
        </div>
      </div>
    );
  }

  if (!project) {
    return (
      <div className="flex flex-col items-center justify-center h-[60vh] space-y-4">
        <FolderKanban className="h-16 w-16 text-zinc-600" />
        <h2 className="text-2xl font-bold text-zinc-50">Project not found</h2>
        <p className="text-zinc-400">This project may have been deleted or you don't have access.</p>
        <Button onClick={() => navigate('/workspace/projects')} variant="outline" className="mt-4">
          Return to Projects
        </Button>
      </div>
    );
  }

  return (
    <motion.div 
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-6 pb-12 max-w-6xl mx-auto"
    >
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-[#111114] p-6 rounded-2xl border border-zinc-800/60 backdrop-blur-md">
        <div className="flex items-start gap-4">
          <Button 
            variant="ghost" 
            size="icon" 
            onClick={() => navigate('/workspace/projects')}
            className="mt-1 bg-zinc-800/50 hover:bg-zinc-700 text-zinc-400 hover:text-zinc-50 shrink-0"
          >
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-3xl font-bold text-zinc-50 tracking-tight">{project.name}</h1>
              <Badge variant="outline" className="bg-zinc-900 text-zinc-200 border-zinc-700">
                {project.status || 'Active'}
              </Badge>
            </div>
            <p className="text-zinc-400 mt-2 max-w-2xl text-sm leading-relaxed">
              {project.description || "No description provided."}
            </p>
            <div className="flex items-center gap-4 mt-4 text-xs text-zinc-500">
              <span className="flex items-center gap-1.5"><Clock className="h-3.5 w-3.5" /> Updated {new Date(project.updated_at).toLocaleDateString()}</span>
              <span className="flex items-center gap-1.5"><Info className="h-3.5 w-3.5" /> ID: {project.id.split('-')[0]}...</span>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button 
            onClick={handleAIRefine}
            disabled={isAIRefining}
            variant="outline" 
            className="bg-cyan-950/40 border-cyan-800/60 text-cyan-300 hover:bg-cyan-900/60"
          >
            {isAIRefining ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Wand2 className="h-4 w-4 mr-2 text-cyan-400" />}
            Refine with AI
          </Button>

          <Button 
            onClick={handleUpgrade}
            disabled={isUpgrading}
            variant="outline" 
            className="bg-amber-950/40 border-amber-800/60 text-amber-300 hover:bg-amber-900/60"
          >
            {isUpgrading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Zap className="h-4 w-4 mr-2 text-amber-400" />}
            Upgrade Tier
          </Button>

          <Button 
            onClick={() => setIsShareOpen(true)}
            variant="outline" 
            className="bg-zinc-800 border-zinc-700 hover:bg-zinc-700 text-zinc-200"
          >
            <Share2 className="h-4 w-4 mr-2" /> Share
          </Button>

          <Button 
            onClick={() => setIsEditOpen(true)}
            variant="outline" 
            className="bg-zinc-800 border-zinc-700 hover:bg-zinc-700 text-zinc-200"
          >
            <Edit2 className="h-4 w-4 mr-2" /> Edit
          </Button>

          <Button 
            variant="destructive" 
            onClick={() => setShowDeleteConfirm(true)} 
            disabled={isDeleting} 
            className="bg-rose-600/20 text-rose-400 hover:bg-rose-600/40 border border-rose-600/30"
          >
            <Trash2 className="h-4 w-4 mr-2" /> Delete
          </Button>
        </div>
      </div>

      {/* Stats row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="bg-[#111114] border-zinc-800/60">
          <CardContent className="p-4 flex items-center gap-4">
            <div className="p-3 bg-zinc-900 rounded-xl"><Database className="h-5 w-5 text-zinc-200" /></div>
            <div>
              <p className="text-xs font-medium text-zinc-400 uppercase tracking-wider">Datasets</p>
              <p className="text-2xl font-bold text-zinc-50">{datasets?.length || 0}</p>
            </div>
          </CardContent>
        </Card>
        <Card className="bg-[#111114] border-zinc-800/60">
          <CardContent className="p-4 flex items-center gap-4">
            <div className="p-3 bg-emerald-500/10 rounded-xl"><BarChart3 className="h-5 w-5 text-emerald-400" /></div>
            <div>
              <p className="text-xs font-medium text-zinc-400 uppercase tracking-wider">Reports</p>
              <p className="text-2xl font-bold text-zinc-50">{reports?.length || 0}</p>
            </div>
          </CardContent>
        </Card>
        <Card className="bg-[#111114] border-zinc-800/60">
          <CardContent className="p-4 flex items-center gap-4">
            <div className="p-3 bg-amber-500/10 rounded-xl"><MessageSquare className="h-5 w-5 text-amber-400" /></div>
            <div>
              <p className="text-xs font-medium text-zinc-400 uppercase tracking-wider">AI Chats</p>
              <p className="text-2xl font-bold text-zinc-50">{aiConversations?.length || 0}</p>
            </div>
          </CardContent>
        </Card>
        <Card className="bg-[#111114] border-zinc-800/60">
          <CardContent className="p-4 flex items-center gap-4">
            <div className="p-3 bg-cyan-500/10 rounded-xl"><RefreshCw className="h-5 w-5 text-cyan-400" /></div>
            <div>
              <p className="text-xs font-medium text-zinc-400 uppercase tracking-wider">Sync Events</p>
              <p className="text-2xl font-bold text-zinc-50">{activities?.length || 0}</p>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          {/* Project Analytics Chart */}
          <Card className="bg-[#111114] border-zinc-800">
            <CardHeader>
              <CardTitle className="text-lg text-zinc-50 flex items-center gap-2">
                <TrendingUp className="h-5 w-5 text-zinc-200" /> Project Analytics
              </CardTitle>
              <CardDescription>Activity volume over the last 7 days</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                    <defs>
                      <linearGradient id="colorEvents" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#818cf8" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#818cf8" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#334155" vertical={false} />
                    <XAxis 
                      dataKey="name" 
                      stroke="#94a3b8" 
                      fontSize={12} 
                      tickLine={false} 
                      axisLine={false} 
                      dy={10} 
                    />
                    <YAxis 
                      stroke="#94a3b8" 
                      fontSize={12} 
                      tickLine={false} 
                      axisLine={false} 
                      tickFormatter={(value) => `${value}`} 
                    />
                    <Tooltip 
                      contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', borderRadius: '8px', color: '#f8fafc' }}
                      itemStyle={{ color: '#818cf8' }}
                    />
                    <Area 
                      type="monotone" 
                      dataKey="events" 
                      name="Activities" 
                      stroke="#818cf8" 
                      strokeWidth={2} 
                      fillOpacity={1} 
                      fill="url(#colorEvents)" 
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

          {/* Datasets */}
          <Card className="bg-[#111114] border-zinc-800">
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-lg text-zinc-50 flex items-center gap-2">
                  <Database className="h-5 w-5 text-zinc-200" /> Datasets
                </CardTitle>
                <CardDescription>Data sources connected to this project</CardDescription>
              </div>
              <Button onClick={() => navigate('/workspace/datasets')} size="sm" className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200"><Plus className="h-4 w-4 mr-1" /> Add</Button>
            </CardHeader>
            <CardContent>
              {isDatasetsLoading ? (
                <div className="text-zinc-500 text-sm p-4">Loading datasets...</div>
              ) : datasets?.length === 0 ? (
                <div className="text-zinc-500 text-sm p-8 text-center bg-[#09090b]/50 rounded-xl border border-dashed border-zinc-800">
                  No datasets found. <span onClick={() => navigate('/workspace/datasets')} className="text-zinc-200 underline cursor-pointer">Add a dataset</span> to start analysis.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {datasets?.map(ds => (
                    <Link key={ds.id} to={`/workspace/datasets/${ds.id}`}>
                      <div className="p-4 bg-[#09090b]/50 rounded-xl border border-zinc-800 hover:border-zinc-700 transition-colors group cursor-pointer h-full">
                        <div className="flex items-start justify-between">
                          <div className="flex items-center gap-3">
                            <div className="p-2 bg-[#111114] rounded-lg group-hover:bg-zinc-900 transition-colors">
                              <FileText className="h-4 w-4 text-zinc-400 group-hover:text-zinc-200" />
                            </div>
                            <div>
                              <p className="text-sm font-medium text-zinc-50 truncate max-w-[120px]" title={ds.name}>{ds.name}</p>
                              <p className="text-[10px] text-zinc-500 mt-0.5">{ds.type?.toUpperCase() || 'CSV'} • {(ds.size_bytes / 1024).toFixed(1)} KB</p>
                            </div>
                          </div>
                        </div>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Reports */}
          <Card className="bg-[#111114] border-zinc-800">
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-lg text-zinc-50 flex items-center gap-2">
                  <BarChart3 className="h-5 w-5 text-emerald-400" /> Reports
                </CardTitle>
                <CardDescription>Generated executive summaries</CardDescription>
              </div>
              <Button onClick={() => navigate('/workspace/reports')} size="sm" className="bg-emerald-600 hover:bg-emerald-500"><Plus className="h-4 w-4 mr-1" /> New</Button>
            </CardHeader>
            <CardContent>
              {isReportsLoading ? (
                <div className="text-zinc-500 text-sm p-4">Loading reports...</div>
              ) : reports?.length === 0 ? (
                <div className="text-zinc-500 text-sm p-8 text-center bg-[#09090b]/50 rounded-xl border border-dashed border-zinc-800">
                  No reports generated yet.
                </div>
              ) : (
                <div className="space-y-2">
                  {reports?.map(report => (
                    <div key={report.id} className="flex items-center justify-between p-3 bg-[#09090b]/50 border border-zinc-800 rounded-lg hover:bg-[#111114] transition-colors">
                      <div className="flex items-center gap-3">
                        <FileText className="h-4 w-4 text-zinc-400" />
                        <div>
                          <p className="text-sm font-medium text-zinc-200">{report.title || 'Untitled Report'}</p>
                          <p className="text-[10px] text-zinc-500">{new Date(report.created_at).toLocaleString()}</p>
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => navigate('/workspace/reports')}
                        className="h-8 px-2 text-zinc-400 hover:text-zinc-50"
                      >
                        View
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Sidebar */}
        <div className="space-y-6">
          <Card className="bg-[#111114] border-zinc-800">
            <CardHeader>
              <CardTitle className="text-base text-zinc-50 flex items-center gap-2">
                <Activity className="h-4 w-4 text-cyan-400" /> Activity Timeline
              </CardTitle>
            </CardHeader>
            <CardContent>
              {isActivitiesLoading ? (
                <div className="text-zinc-500 text-sm">Loading activity...</div>
              ) : activities?.length === 0 ? (
                <div className="text-zinc-500 text-sm text-center py-4">No recent activity</div>
              ) : (
                <div className="relative border-l border-zinc-800 ml-3 space-y-6">
                  {activities?.map((act, i) => (
                    <div key={act.id || i} className="relative pl-6">
                      <div className="absolute w-3 h-3 bg-[#111114] border-2 border-cyan-500 rounded-full -left-[1.5px] top-1.5" />
                      <p className="text-sm text-zinc-300">{act.action}</p>
                      <p className="text-[10px] text-zinc-500 mt-1">{new Date(act.created_at).toLocaleString()}</p>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
          
          <Card className="bg-[#111114] border-zinc-800">
            <CardHeader>
              <CardTitle className="text-base text-zinc-50 flex items-center gap-2">
                <Zap className="h-4 w-4 text-amber-400" /> Quick Actions
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <Button onClick={() => navigate('/workspace/reports')} variant="outline" className="w-full justify-start text-zinc-300 hover:text-zinc-50 border-zinc-700 bg-[#09090b]/50">
                <BarChart3 className="h-4 w-4 mr-2 text-emerald-400" /> Generate Report
              </Button>
              <Button onClick={() => navigate('/workspace/ai/chat')} variant="outline" className="w-full justify-start text-zinc-300 hover:text-zinc-50 border-zinc-700 bg-[#09090b]/50">
                <MessageSquare className="h-4 w-4 mr-2 text-amber-400" /> AI Analyst Chat
              </Button>
              <Button onClick={() => navigate('/workspace/datasets')} variant="outline" className="w-full justify-start text-zinc-300 hover:text-zinc-50 border-zinc-700 bg-[#09090b]/50">
                <Database className="h-4 w-4 mr-2 text-zinc-200" /> Import Data
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Edit Project Dialog */}
      {isEditOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-[#111114] border border-zinc-800 rounded-2xl p-6 max-w-md w-full space-y-4 shadow-2xl relative"
          >
            <h3 className="text-xl font-bold text-zinc-50 flex items-center gap-2">
              <Edit2 className="h-5 w-5 text-zinc-200" /> Refine Project Details
            </h3>
            
            <div className="space-y-3">
              <div>
                <label className="text-xs text-zinc-400 font-medium block mb-1">Project Name</label>
                <input 
                  type="text" 
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full bg-[#09090b] border border-zinc-800 rounded-xl px-3 py-2 text-sm text-zinc-50 focus:outline-none focus:border-zinc-700"
                  placeholder="e.g., Q3 Financial Audit"
                />
              </div>

              <div>
                <label className="text-xs text-zinc-400 font-medium block mb-1">Description / Focus Scope</label>
                <textarea 
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  rows={3}
                  className="w-full bg-[#09090b] border border-zinc-800 rounded-xl px-3 py-2 text-sm text-zinc-50 focus:outline-none focus:border-zinc-700 resize-none"
                  placeholder="Describe project research goals..."
                />
              </div>

              <div>
                <label className="text-xs text-zinc-400 font-medium block mb-1">Industry Vertical</label>
                <select 
                  value={editIndustry}
                  onChange={(e) => setEditIndustry(e.target.value)}
                  className="w-full bg-[#09090b] border border-zinc-800 rounded-xl px-3 py-2 text-sm text-zinc-50 focus:outline-none focus:border-zinc-700"
                >
                  <option value="finance">Finance & Banking</option>
                  <option value="healthcare">Healthcare & Life Sciences</option>
                  <option value="ecommerce">E-Commerce & Retail</option>
                  <option value="technology">SaaS & Technology</option>
                  <option value="energy">Energy & Infrastructure</option>
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <Button 
                variant="ghost" 
                onClick={() => setIsEditOpen(false)}
                className="text-zinc-400 hover:text-zinc-50"
              >
                Cancel
              </Button>
              <Button 
                onClick={handleSaveEdit}
                disabled={isSavingEdit}
                className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200"
              >
                {isSavingEdit ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Check className="h-4 w-4 mr-1" />}
                Save Changes
              </Button>
            </div>
          </motion.div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {showDeleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="bg-[#111114] border border-zinc-800 rounded-2xl p-6 max-w-md w-full space-y-4 shadow-2xl">
            <h3 className="text-lg font-bold text-zinc-50">Delete Project</h3>
            <p className="text-sm text-zinc-400">
              Permanently delete <span className="text-zinc-100 font-medium">"{project?.name}"</span>? This action cannot be undone.
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setShowDeleteConfirm(false)} className="text-zinc-400 hover:text-zinc-50">
                Cancel
              </Button>
              <Button onClick={handleDelete} disabled={isDeleting} className="bg-rose-600 text-white hover:bg-rose-500">
                {isDeleting ? "Deleting..." : "Delete Project"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Share Dialog */}
      <ShareDialog 
        isOpen={isShareOpen}
        onClose={() => setIsShareOpen(false)}
        title={`Project: ${project?.name || 'Untitled'}`}
        shareUrl={`${window.location.origin}/workspace/projects/${id}`}
      />
    </motion.div>
  );
}
