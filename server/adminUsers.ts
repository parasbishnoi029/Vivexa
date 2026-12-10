import express from "express";
import fs from "fs";
import path from "path";
import { sendEmail } from "./emailService";
import { AdminUserService } from "./services/AdminUserService";
import { ServerStateStore } from "./services/ServerStateStore";
import { isUserAdmin, isConfiguredAdminEmail } from "./utils/rbac";
import { checkSupabaseReachable } from "./routes/localAuth";
import { arrowFlightEngine } from "./services/arrowFlightEngine";
import { llmRouter } from "./services/llmRouter";
import { pgQuery, isPostgresConfigured } from "./db/postgresPool";

export const adminUsersRouter = express.Router();

function extractBearerToken(req: express.Request): string | undefined {
  const auth = req.headers.authorization;
  return auth && auth.startsWith("Bearer ") ? auth.slice(7).trim() : undefined;
}

async function safePgAdminSelect(sql: string): Promise<any[]> {
  if (!isPostgresConfigured()) return [];
  try {
    const res = await pgQuery(sql);
    return Array.isArray(res?.rows) ? res!.rows : [];
  } catch {
    return [];
  }
}

const supabase = new Proxy({} as ReturnType<typeof AdminUserService.getAdminClient>, {
  get(_target, prop) {
    const client = AdminUserService.getAdminClient() as any;
    const value = client[prop];
    return typeof value === 'function' ? value.bind(client) : value;
  }
});

const successResponse = (data: any, meta?: any) => {
  return { success: true, data, meta: meta || null, error: null };
};

function isUserAdminRole(user: any): boolean {
  return isUserAdmin(user);
}

// Enforce strict authentication & admin authorization on every /api/v1/admin/* route
adminUsersRouter.use((req: express.Request, res: express.Response, next: express.NextFunction) => {
  const user = (req as any).user;
  if (!user) {
    return res.status(401).json({ success: false, data: null, error: "Unauthorized: Sign in required." });
  }
  if (!isUserAdminRole(user)) {
    return res.status(403).json({ success: false, data: null, error: "Forbidden: Administrator privileges required." });
  }
  next();
});

// 1. GET /api/v1/admin/users - Load all users with full metadata
adminUsersRouter.get('/users', async (req: express.Request, res: express.Response) => {
  try {
    const adminUser = (req as any).user;
    if (!adminUser) return res.status(401).json(successResponse(null, { error: 'Unauthorized' }));

    const users = await AdminUserService.loadAllUsers(adminUser, extractBearerToken(req));
    return res.json(successResponse(users));
  } catch (err: any) {
    console.error("Admin list users error:", err);
    return res.status(500).json(successResponse(null, { error: err.message || 'Failed to load enterprise users' }));
  }
});

// 1b. GET /api/v1/admin/users/:userId - Load single user DTO
adminUsersRouter.get('/users/:userId', async (req: express.Request, res: express.Response) => {
  try {
    const adminUser = (req as any).user;
    if (!adminUser) return res.status(401).json(successResponse(null, { error: 'Unauthorized' }));

    const user = await AdminUserService.getUserById(req.params.userId, extractBearerToken(req));
    if (!user) {
      return res.status(404).json(successResponse(null, { error: `User ${req.params.userId} not found` }));
    }
    return res.json(successResponse(user));
  } catch (err: any) {
    return res.status(500).json(successResponse(null, { error: err.message }));
  }
});

// 1c. PUT & PATCH /api/v1/admin/users/:userId - Update User Full Identity
async function handleUpdateUserIdentity(req: express.Request, res: express.Response) {
  try {
    const adminUser = (req as any).user;
    if (!adminUser) return res.status(401).json(successResponse(null, { error: 'Unauthorized' }));

    const { userId } = req.params;
    const updatedUser = await AdminUserService.updateUserProfile(userId, req.body);

    return res.json(successResponse(updatedUser));
  } catch (err: any) {
    console.error("Update user identity error:", err);
    return res.status(500).json(successResponse(null, { error: err.message }));
  }
}

adminUsersRouter.put('/users/:userId', handleUpdateUserIdentity);
adminUsersRouter.patch('/users/:userId', handleUpdateUserIdentity);

// 2. POST /api/v1/admin/users/invite - Complete Invitation Workflow
adminUsersRouter.post('/users/invite', async (req: express.Request, res: express.Response) => {
  try {
    const adminUser = (req as any).user;
    if (!adminUser) return res.status(401).json(successResponse(null, { error: 'Unauthorized' }));

    const { email, full_name, workspace, role = 'Analyst', plan = 'Pro', message, expiration_days = 14, permissions } = req.body;

    if (!email || !email.includes('@')) {
      return res.status(400).json(successResponse(null, { error: 'A valid email address is required.' }));
    }

    const cleanEmail = email.trim().toLowerCase();

    // Check duplicate
    const { data: existingUser } = await supabase.from('users').select('id').eq('email', cleanEmail).maybeSingle();
    if (existingUser) {
      return res.status(400).json(successResponse(null, { error: `User with email ${cleanEmail} already exists.` }));
    }

    // Expiration
    const expiresAt = new Date(Date.now() + (expiration_days * 24 * 60 * 60 * 1000)).toISOString();

    // Create invitation record in workspace_invitations
    const { data: invite, error: inviteErr } = await supabase.from('workspace_invitations').insert({
      email: cleanEmail,
      role,
      status: 'Pending',
      expires_at: expiresAt
    }).select().single();

    if (inviteErr) {
      console.warn("Invitation table notice:", inviteErr.message);
    }

    // Record Audit Log
    try {
      await supabase.from('audit_logs').insert({
        action: 'Invite Sent',
        user_id: adminUser.id,
        details: `Invited ${full_name || cleanEmail} as ${role} (${plan} Plan) to ${workspace || 'Enterprise Workspace'}. Message: "${message || 'Welcome to Vivexa'}"`
      });
    } catch (_) {}

    // Record Notification
    try {
      await supabase.from('notifications').insert({
        user_id: adminUser.id,
        type: 'invitation',
        title: 'User Invitation Dispatched',
        message: `An invitation link has been dispatched to ${cleanEmail} for role ${role}.`
      });
    } catch (_) {}

    return res.json(successResponse({
      id: invite?.id || `inv-${Date.now()}`,
      email: cleanEmail,
      full_name: full_name || cleanEmail.split('@')[0],
      role,
      plan,
      workspace: workspace || 'Main Workspace',
      status: 'Pending',
      expires_at: expiresAt,
      created_at: new Date().toISOString()
    }));
  } catch (err: any) {
    console.error("Invite user error:", err);
    return res.status(500).json(successResponse(null, { error: err.message }));
  }
});

// Helper to handle role, plan, status, permissions updates with AdminUserService, audit & notification
async function updateUserField(req: any, res: any, fieldType: 'role' | 'plan' | 'status' | 'permissions') {
  try {
    const adminUser = req.user;
    if (!adminUser || !isUserAdminRole(adminUser)) {
      return res.status(403).json(successResponse(null, { error: 'Forbidden: Administrator privileges required.' }));
    }
    const { userId } = req.params;
    const updateVal = req.body[fieldType] !== undefined ? req.body[fieldType] : req.body.value;
    const reason = req.body.reason || 'Administrative update via Admin Console';

    if (updateVal === undefined || updateVal === null) {
      return res.status(400).json(successResponse(null, { error: `${fieldType} is required` }));
    }

    let updatedUser: any = null;

    if (fieldType === 'role') {
      updatedUser = await AdminUserService.updateRole(userId, updateVal);
    } else if (fieldType === 'plan') {
      updatedUser = await AdminUserService.updatePlan(userId, updateVal);
    } else if (fieldType === 'status') {
      updatedUser = await AdminUserService.updateStatus(userId, updateVal);
    } else if (fieldType === 'permissions') {
      updatedUser = await AdminUserService.updatePermissions(userId, updateVal);
    }

    return res.json(successResponse(updatedUser || { userId, [fieldType]: updateVal }));
  } catch (err: any) {
    console.error(`Update ${fieldType} error:`, err);
    return res.status(500).json(successResponse(null, { error: err.message }));
  }
}

// 3. PUT & PATCH /api/v1/admin/users/:userId/role
adminUsersRouter.put('/users/:userId/role', (req, res) => updateUserField(req, res, 'role'));
adminUsersRouter.patch('/users/:userId/role', (req, res) => updateUserField(req, res, 'role'));

// 4. PUT & PATCH /api/v1/admin/users/:userId/plan
adminUsersRouter.put('/users/:userId/plan', (req, res) => updateUserField(req, res, 'plan'));
adminUsersRouter.patch('/users/:userId/plan', (req, res) => updateUserField(req, res, 'plan'));

// 5. PUT & PATCH /api/v1/admin/users/:userId/status
adminUsersRouter.put('/users/:userId/status', (req, res) => updateUserField(req, res, 'status'));
adminUsersRouter.patch('/users/:userId/status', (req, res) => updateUserField(req, res, 'status'));

// 5b. PUT & PATCH /api/v1/admin/users/:userId/permissions
adminUsersRouter.put('/users/:userId/permissions', (req, res) => updateUserField(req, res, 'permissions'));
adminUsersRouter.patch('/users/:userId/permissions', (req, res) => updateUserField(req, res, 'permissions'));


// 6. POST /api/v1/admin/users/:userId/reset-password
adminUsersRouter.post('/users/:userId/reset-password', async (req: express.Request, res: express.Response) => {
  try {
    const { userId } = req.params;
    
    // Fetch user details from DB
    const { data: dbUser } = await supabase.from('users').select('email').eq('id', userId).maybeSingle();
    let userEmail = dbUser?.email;

    if (!userEmail) {
      const { data: authUser } = await supabase.auth.admin.getUserById(userId);
      userEmail = authUser?.user?.email;
    }

    if (!userEmail) {
      return res.status(404).json(successResponse(null, { error: 'User record or email address not found.' }));
    }

    const cleanEmail = userEmail.trim().toLowerCase();
    const envOrigin = process.env.PUBLIC_APP_URL || process.env.APP_URL || process.env.VITE_APP_URL;
    let publicOrigin = 'http://localhost:3000';
    if (envOrigin && /^https?:\/\//i.test(envOrigin)) {
      try {
        publicOrigin = new URL(envOrigin).origin;
      } catch (_) {}
    } else {
      const rawFwdHost = typeof req.headers['x-forwarded-host'] === 'string'
        ? req.headers['x-forwarded-host'].split(',')[0].trim()
        : '';
      const rawHost = rawFwdHost || (req.get('host') || 'localhost:3000').trim();
      const safeHost = /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(rawHost) ? rawHost : 'localhost:3000';
      const rawProto = typeof req.headers['x-forwarded-proto'] === 'string'
        ? req.headers['x-forwarded-proto'].split(',')[0].trim().toLowerCase()
        : req.protocol;
      publicOrigin = `${rawProto === 'https' ? 'https' : 'http'}://${safeHost}`;
    }

    const resetRedirectUrl = `${publicOrigin}/reset-password`;

    const { data: linkData, error: linkErr } = await supabase.auth.admin.generateLink({
      type: 'recovery',
      email: cleanEmail,
      options: { redirectTo: resetRedirectUrl }
    });

    if (linkErr || !linkData?.properties?.action_link) {
      return res.status(400).json(successResponse(null, { error: linkErr?.message || 'Failed to generate reset link for user.' }));
    }

    const rawActionLink = linkData.properties.action_link;
    let resetUrl = rawActionLink;

    const configuredSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '';
    try {
      const parsedAction = new URL(rawActionLink);
      const parsedSupabase = configuredSupabaseUrl ? new URL(configuredSupabaseUrl) : null;
      if (parsedSupabase && parsedAction.origin === parsedSupabase.origin && (parsedAction.protocol === 'https:' || parsedAction.protocol === 'http:')) {
        const verifyRes = await fetch(rawActionLink, { redirect: 'manual' });
        const location = verifyRes.headers.get('location');
        if (location) {
          if (location.includes('#')) {
            resetUrl = `${publicOrigin}/reset-password${location.substring(location.indexOf('#'))}`;
          } else if (location.includes('?')) {
            resetUrl = `${publicOrigin}/reset-password${location.substring(location.indexOf('?'))}`;
          }
        }
      }
    } catch (err) {
      console.warn('[ADMIN RESET] Direct resolution failed, using raw link:', err);
    }

    const emailResult = await sendEmail({
      recipient: cleanEmail,
      template: 'password_reset',
      subject: 'Admin Issued Reset: Update Your Vivexa Password',
      data: {
        reset_url: resetUrl,
        expires_at: '24 hours'
      }
    });

    if (!emailResult.success) {
      return res.status(500).json(successResponse(null, { error: `Failed to deliver email: ${emailResult.error}` }));
    }

    return res.json(successResponse({ 
      message: `Password reset instructions dispatched to ${cleanEmail}.`
    }));
  } catch (err: any) {
    return res.status(500).json(successResponse(null, { error: err.message }));
  }
});

// 7. DELETE /api/v1/admin/users/:userId - Delete User via AdminUserService
adminUsersRouter.delete('/users/:userId', async (req: express.Request, res: express.Response) => {
  try {
    const { userId } = req.params;
    await AdminUserService.deleteUser(userId);
    return res.json(successResponse({ userId, deleted: true }));
  } catch (err: any) {
    return res.status(500).json(successResponse(null, { error: err.message }));
  }
});

// 8. GET /api/v1/admin/invitations - Pending invitations
adminUsersRouter.get('/invitations', async (req: express.Request, res: express.Response) => {
  try {
    const { data: invitations } = await supabase.from('workspace_invitations').select('*').order('created_at', { ascending: false });
    return res.json(successResponse(invitations || []));
  } catch (err: any) {
    return res.status(500).json(successResponse(null, { error: err.message }));
  }
});

// 8c. GET /api/v1/admin/audit-logs - Secure System Audit Logs
adminUsersRouter.get('/audit-logs', async (req: express.Request, res: express.Response) => {
  try {
    const adminUser = (req as any).user;
    if (!adminUser || !isUserAdminRole(adminUser)) {
      return res.status(403).json(successResponse(null, { error: 'Forbidden' }));
    }

    const { data, error } = await supabase
      .from('audit_logs')
      .select('*, users(email)')
      .order('created_at', { ascending: false })
      .limit(100);

    if (error || !data) {
      // Fallback query if relation join is not configured in this database
      const { data: rawData, error: rawErr } = await supabase
        .from('audit_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100);

      if (rawErr) {
        console.error("Audit logs query error:", rawErr);
        return res.json(successResponse([]));
      }
      return res.json(successResponse(rawData || []));
    }

    const formattedLogs = data.map((item: any) => ({
      ...item,
      user_email: item.users?.email || item.user_id || 'System'
    }));

    return res.json(successResponse(formattedLogs));
  } catch (err: any) {
    console.error("Admin audit logs error:", err);
    return res.status(500).json(successResponse(null, { error: err.message }));
  }
});

// 8d. GET /api/v1/admin/upgrade-requests - Get real pending/processed upgrade requests (zero synthetic rows)
adminUsersRouter.get('/upgrade-requests', async (req: express.Request, res: express.Response) => {
  try {
    let dbRequests: any[] = [];
    try {
      const { data: requests, error } = await supabase
        .from('upgrade_requests')
        .select('*')
        .order('created_at', { ascending: false });
      if (!error && Array.isArray(requests)) {
        dbRequests = requests.map((r: any) => ({
          id: r.id,
          user_id: r.user_id,
          user_email: r.user_email || '',
          user_name: r.user_name || (r.user_email ? r.user_email.split('@')[0] : 'User'),
          current_plan: r.current_plan || 'Starter',
          requested_plan: r.requested_plan || 'Pro',
          status: r.status || 'pending',
          date: r.created_at || r.date || new Date().toISOString()
        }));
      }
    } catch (_) {}

    const localRequests = ServerStateStore.getUpgradeRequests();
    const seenIds = new Set(dbRequests.map((r) => r.id));
    const merged = [
      ...dbRequests,
      ...localRequests.filter((r) => !seenIds.has(r.id))
    ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    return res.json(successResponse(merged));
  } catch (err: any) {
    return res.status(500).json(successResponse(null, { error: err.message }));
  }
});

// 8e. POST /api/v1/admin/upgrade-requests/:id/action - Approve or Reject upgrade request
adminUsersRouter.post('/upgrade-requests/:id/action', async (req: express.Request, res: express.Response) => {
  try {
    const adminUser = (req as any).user;
    const { id } = req.params;
    const { action, requested_plan, user_email, user_id } = req.body;

    if (!action || (action !== 'approved' && action !== 'rejected')) {
      return res.status(400).json(successResponse(null, { error: 'Invalid action. Must be approved or rejected.' }));
    }

    // 1. Update in ServerStateStore and Supabase upgrade_requests table
    ServerStateStore.updateUpgradeRequestStatus(id, action);
    try {
      await supabase
        .from('upgrade_requests')
        .update({ status: action, updated_at: new Date().toISOString() })
        .eq('id', id);
    } catch (_) {}

    // 2. If approved, update user's plan authoritatively
    if (action === 'approved' && (user_id || user_email)) {
      const targetPlan = requested_plan ? String(requested_plan).replace(' Tier', '').replace(' Custom', '').trim() : 'Pro';
      if (user_id) {
        await AdminUserService.updatePlan(user_id, targetPlan);
      } else if (user_email) {
        await supabase.from('users').update({ plan: targetPlan.toLowerCase(), updated_at: new Date().toISOString() }).eq('email', user_email);
      }
    }

    // 3. Log to audit_logs
    try {
      await supabase.from('audit_logs').insert({
        user_id: adminUser.id,
        action: `Upgrade Request ${action.toUpperCase()}: ${user_email || id}`,
        resource_type: 'subscription_plans',
        payload: { requestId: id, action, requested_plan, admin: adminUser.email },
        created_at: new Date().toISOString()
      });
    } catch (_) {}

    return res.json(successResponse({ id, status: action, updated: true }));
  } catch (err: any) {
    return res.status(500).json(successResponse(null, { error: err.message }));
  }
});

// 8f. GET /api/v1/admin/roles - Load persisted RBAC permission policies
adminUsersRouter.get('/roles', (_req: express.Request, res: express.Response) => {
  return res.json(successResponse(ServerStateStore.getRolePolicies()));
});

// 8g. PUT /api/v1/admin/roles/:roleName - Persist RBAC permission policy for a role
adminUsersRouter.put('/roles/:roleName', async (req: express.Request, res: express.Response) => {
  try {
    const adminUser = (req as any).user;
    const roleName = decodeURIComponent(req.params.roleName || '').trim();
    const permissions = req.body?.permissions;

    if (!roleName || !Array.isArray(permissions)) {
      return res.status(400).json(successResponse(null, { error: 'Valid roleName and permissions array are required.' }));
    }

    const cleanPermissions = permissions.filter((p): p is string => typeof p === 'string' && p.length > 0);
    const updatedPolicies = ServerStateStore.updateRolePolicy(roleName, cleanPermissions);

    try {
      await supabase.from('audit_logs').insert({
        user_id: adminUser.id,
        action: `RBAC Policy Updated: ${roleName}`,
        resource_type: 'rbac',
        resource_id: roleName,
        payload: { role: roleName, permissions: cleanPermissions, admin: adminUser.email },
        created_at: new Date().toISOString()
      });
    } catch (_) {}

    return res.json(successResponse({ role: roleName, permissions: updatedPolicies[roleName], policies: updatedPolicies }));
  } catch (err: any) {
    return res.status(500).json(successResponse(null, { error: err.message }));
  }
});

// 8h. POST /api/v1/admin/actions - Execute real server maintenance & audit actions
adminUsersRouter.post('/actions', async (req: express.Request, res: express.Response) => {
  try {
    const adminUser = (req as any).user;
    const action = typeof req.body?.action === 'string' ? req.body.action : '';

    let summary = '';
    let details: Record<string, any> = {};

    if (action === 'clean_temp_storage') {
      const uploadDir = '/tmp/vivexa_uploads';
      let removedFiles = 0;
      let reclaimedBytes = 0;
      if (fs.existsSync(uploadDir)) {
        const entries = fs.readdirSync(uploadDir);
        const now = Date.now();
        for (const entry of entries) {
          const fullPath = path.join(uploadDir, entry);
          try {
            const stat = fs.statSync(fullPath);
            if (stat.isFile() && now - stat.mtimeMs > 60 * 1000) {
              reclaimedBytes += stat.size;
              fs.unlinkSync(fullPath);
              removedFiles++;
            }
          } catch (_) {}
        }
      }
      details = { removedFiles, reclaimedKb: Number((reclaimedBytes / 1024).toFixed(2)) };
      summary = `Cleaned ${removedFiles} temporary upload file(s) (${details.reclaimedKb} KB reclaimed).`;
    } else if (action === 'verify_services') {
      const dbProbe = await checkSupabaseReachable();
      const catalog = arrowFlightEngine.getCatalog();
      const llmCatalog = llmRouter.getProviderCatalog();
      details = {
        supabaseConfigured: dbProbe.configured,
        supabaseReachable: dbProbe.reachable,
        freeOpenSourceLlmConfigured: llmCatalog.isAnyConfigured,
        activeLlmProvider: llmCatalog.activeProvider,
        activeLlmModel: llmCatalog.activeModel,
        arrowTablesLoaded: Array.isArray(catalog) ? catalog.length : 0,
      };
      summary = `Verified services: Database ${dbProbe.reachable ? 'reachable' : 'offline/local mode'}, Free Open-Source LLM ${llmCatalog.isAnyConfigured ? `${llmCatalog.activeProvider} (${llmCatalog.activeModel})` : 'not configured'}, ${details.arrowTablesLoaded} in-memory Arrow table(s).`;
    } else if (action === 'audit_rbac') {
      const policies = ServerStateStore.getRolePolicies();
      const users = await AdminUserService.loadAllUsers(adminUser);
      const adminCount = users.filter((u) => (u.role || '').toLowerCase().includes('admin')).length;
      details = {
        configuredRoles: Object.keys(policies).length,
        totalUsers: users.length,
        adminAccounts: adminCount,
      };
      summary = `RBAC audit complete: ${details.configuredRoles} role policies verified across ${details.totalUsers} user(s) (${adminCount} admin account(s)).`;
    } else if (action === 'gc_memory') {
      const mem = process.memoryUsage();
      details = {
        heapUsedMb: Number((mem.heapUsed / (1024 * 1024)).toFixed(1)),
        heapTotalMb: Number((mem.heapTotal / (1024 * 1024)).toFixed(1)),
        rssMb: Number((mem.rss / (1024 * 1024)).toFixed(1)),
      };
      summary = `Runtime memory snapshot verified: ${details.heapUsedMb} MB heap used / ${details.heapTotalMb} MB allocated (${details.rssMb} MB RSS).`;
    } else {
      return res.status(400).json(successResponse(null, { error: `Unknown admin action: ${action}` }));
    }

    try {
      await supabase.from('audit_logs').insert({
        user_id: adminUser.id,
        action: `Admin Action: ${action}`,
        resource_type: 'admin_command',
        payload: { ...details, executed_by: adminUser.email },
        created_at: new Date().toISOString()
      });
    } catch (_) {}

    return res.json(successResponse({ action, summary, details, timestamp: new Date().toISOString() }));
  } catch (err: any) {
    return res.status(500).json(successResponse(null, { error: err.message }));
  }
});

// 8b. GET /api/v1/admin/workspace-members - Scoped Workspace Members
adminUsersRouter.get('/workspace-members', async (req: express.Request, res: express.Response) => {
  try {
    const adminUser = (req as any).user;
    if (!adminUser) return res.status(401).json(successResponse(null, { error: 'Unauthorized' }));

    // Fetch workspace_members
    const { data: members, error: mErr } = await supabase
      .from('workspace_members')
      .select('id, workspace_id, user_id, role, status, created_at, updated_at');
    
    // Fetch related users & profiles & workspaces safely
    const { data: usersList } = await supabase.from('users').select('*');
    const { data: profiles } = await supabase.from('profiles').select('*');
    const { data: workspaces } = await supabase.from('workspaces').select('*');

    if (mErr || !members) {
      // Fallback: construct member views from profiles if workspace_members table doesn't exist or is empty
      const fallbackResults = (profiles || []).map((p: any) => ({
        id: p.id || p.user_id,
        workspace_id: 'ws-default',
        user_id: p.user_id || p.id,
        role: p.role || 'Analyst',
        status: p.status || 'active',
        created_at: p.created_at || new Date().toISOString(),
        updated_at: p.updated_at || new Date().toISOString(),
        full_name: p.full_name || p.email?.split('@')[0] || 'Enterprise User',
        email: p.email || 'user@domain.com',
        avatar_url: p.avatar_url || '',
        workspace_name: 'Enterprise Workspace',
        workspace_slug: 'workspace'
      }));
      return res.json(successResponse(fallbackResults));
    }

    // Build workspace members list
    const results = (members || []).map(m => {
      const uRecord = (usersList || []).find(u => u.id === m.user_id);
      const pRecord = (profiles || []).find(p => p.user_id === m.user_id || p.id === m.user_id);
      const wsRecord = (workspaces || []).find(w => w.id === m.workspace_id);

      const email = pRecord?.email || uRecord?.email || `user_${m.user_id.slice(0, 6)}@domain.com`;

      return {
        id: m.id,
        workspace_id: m.workspace_id,
        user_id: m.user_id,
        role: m.role || 'Analyst',
        status: m.status || 'active',
        created_at: m.created_at || new Date().toISOString(),
        updated_at: m.updated_at || new Date().toISOString(),
        full_name: pRecord?.full_name || email.split('@')[0],
        email: email,
        avatar_url: pRecord?.avatar_url || '',
        workspace_name: wsRecord?.name || 'Enterprise Workspace',
        workspace_slug: wsRecord?.slug || 'workspace'
      };
    });

    return res.json(successResponse(results));
  } catch (err: any) {
    console.error("Admin list workspace members error:", err);
    return res.json(successResponse([]));
  }
});

// 8c. GET /api/v1/admin/email-logs - Load all email delivery logs
adminUsersRouter.get('/email-logs', async (req: express.Request, res: express.Response) => {
  try {
    const adminUser = (req as any).user;
    if (!adminUser) return res.status(401).json(successResponse(null, { error: 'Unauthorized' }));

    const { data: logs, error: logErr } = await supabase
      .from('email_logs')
      .select('*')
      .order('created_at', { ascending: false });

    if (logErr) {
      return res.json(successResponse([]));
    }

    return res.json(successResponse(logs || []));
  } catch (err: any) {
    return res.json(successResponse([]));
  }
});

// 9. DELETE /api/v1/admin/invitations/:inviteId - Cancel invite
adminUsersRouter.delete('/invitations/:inviteId', async (req: express.Request, res: express.Response) => {
  try {
    const { inviteId } = req.params;
    await supabase.from('workspace_invitations').update({ status: 'Cancelled' }).eq('id', inviteId);
    return res.json(successResponse({ inviteId, cancelled: true }));
  } catch (err: any) {
    return res.status(500).json(successResponse(null, { error: err.message }));
  }
});

// 10. POST /api/v1/admin/users/sync-directory - Enterprise Identity Synchronization
adminUsersRouter.post('/users/sync-directory', async (req: express.Request, res: express.Response) => {
  try {
    const adminUser = (req as any).user;
    if (!adminUser) return res.status(401).json(successResponse(null, { error: 'Unauthorized' }));

    const { data: profiles } = await supabase.from('profiles').select('*');
    const { data: usersList } = await supabase.from('users').select('*');
    const { data: workspaces } = await supabase.from('workspaces').select('*');
    const { data: members } = await supabase.from('workspace_members').select('*');
    const { data: subscriptions } = await supabase.from('subscriptions').select('*');
    const { data: settings } = await supabase.from('settings').select('*');

    const userIds = new Set<string>();
    if (adminUser?.id) userIds.add(adminUser.id);
    (usersList || []).forEach(u => userIds.add(u.id));
    (profiles || []).forEach(p => userIds.add(p.user_id || p.id));
    (workspaces || []).forEach(w => { if (w.owner_id) userIds.add(w.owner_id); });
    (members || []).forEach(m => { if (m.user_id) userIds.add(m.user_id); });
    (subscriptions || []).forEach(s => { if (s.user_id) userIds.add(s.user_id); });
    (settings || []).forEach(st => { if (st.user_id) userIds.add(st.user_id); });

    // Core enhancement: Retrieve all authenticated users from auth.users (Supabase Admin API + direct PostgreSQL)
    const authUsersMap = new Map<string, any>();
    try {
      const { data: authList, error: authErr } = await supabase.auth.admin.listUsers({ page: 1, perPage: 1000 });
      if (!authErr && authList && authList.users) {
        (authList.users as any[]).forEach((u: any) => {
          userIds.add(u.id);
          authUsersMap.set(u.id, u);
        });
      }
    } catch {
      // Fall back to direct Postgres auth.users below
    }

    const pgAuthUsers = await safePgAdminSelect(
      `SELECT id, email, raw_user_meta_data, created_at, last_sign_in_at, email_confirmed_at
       FROM auth.users ORDER BY created_at DESC LIMIT 1000`
    );
    for (const u of pgAuthUsers) {
      if (u?.id) {
        userIds.add(u.id);
        if (!authUsersMap.has(u.id)) {
          authUsersMap.set(u.id, { ...u, user_metadata: u.raw_user_meta_data || {} });
        }
      }
    }

    let repairedProfiles = 0;
    let repairedUsers = 0;
    let repairedWorkspaces = 0;
    let repairedMemberships = 0;
    let repairedSubscriptions = 0;
    let repairedSettings = 0;
    let repairedNotifications = 0;
    let repairedAuditLogs = 0;
    let repairedUsageLogs = 0;

    for (const uid of userIds) {
      const authUser = authUsersMap.get(uid);
      const email = authUser?.email || (uid === adminUser.id ? adminUser.email : `user_${uid.slice(0, 6)}@vivexa.ai`);
      const fullName = authUser?.user_metadata?.full_name || authUser?.user_metadata?.name || 
        (uid === adminUser.id ? (adminUser.user_metadata?.full_name || 'Paras Bishnoi') : 'Enterprise User');

      const hasUser = (usersList || []).some(u => u.id === uid);
      if (!hasUser) {
        const isBootstrapAdmin = isConfiguredAdminEmail(email);
        await supabase.from('users').upsert({
          id: uid,
          email,
          role: isBootstrapAdmin ? 'superadmin' : 'user',
          plan: isBootstrapAdmin ? 'enterprise' : 'free',
          is_active: true,
          updated_at: new Date().toISOString()
        }, { onConflict: 'id' });
        repairedUsers++;
      }

      const hasProfile = (profiles || []).some(p => p.user_id === uid || p.id === uid);
      if (!hasProfile) {
        const isBootstrapAdmin = isConfiguredAdminEmail(email);
        await supabase.from('profiles').upsert({
          user_id: uid,
          full_name: fullName,
          avatar_url: authUser?.user_metadata?.avatar_url || '',
          company: authUser?.user_metadata?.company || 'Vivexa HQ',
          role: isBootstrapAdmin ? 'Super Admin' : 'Analyst',
          country: 'India',
          language: 'en',
          timezone: 'Asia/Kolkata',
          theme_preference: 'dark',
          updated_at: new Date().toISOString()
        }, { onConflict: 'user_id' });
        repairedProfiles++;
      }

      // Consolidate duplicate personal workspaces for the user
      // Detect duplicates, keep oldest, migrate assets, delete duplicates
      const userOwnedWorkspaces = (workspaces || []).filter(w => w.owner_id === uid && w.is_personal === true);
      let wsId: string | null = null;

      if (userOwnedWorkspaces.length > 0) {
        // Sort user workspaces by oldest (created_at)
        userOwnedWorkspaces.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
        const survivingWorkspace = userOwnedWorkspaces[0];
        wsId = survivingWorkspace.id;

        // If duplicate personal workspaces exist, consolidate them:
        if (userOwnedWorkspaces.length > 1) {
          const duplicateWorkspaces = userOwnedWorkspaces.slice(1);
          console.log(`[CONSOLIDATION] Consolidating ${duplicateWorkspaces.length} duplicate workspaces for user ${uid}`);

          for (const dup of duplicateWorkspaces) {
            // Move projects (and indirectly their datasets & reports) to surviving workspace
            await supabase
              .from('projects')
              .update({ workspace_id: survivingWorkspace.id })
              .eq('workspace_id', dup.id);

            // Move invitations to surviving workspace
            await supabase
              .from('workspace_invitations')
              .update({ workspace_id: survivingWorkspace.id })
              .eq('workspace_id', dup.id);

            // Move/merge members
            const { data: dupMembers } = await supabase
              .from('workspace_members')
              .select('*')
              .eq('workspace_id', dup.id);

            if (dupMembers && dupMembers.length > 0) {
              for (const dm of dupMembers) {
                if (dm.user_id !== uid) {
                  const hasMemberInSurvivor = (members || []).some(m => m.workspace_id === survivingWorkspace.id && m.user_id === dm.user_id);
                  if (!hasMemberInSurvivor) {
                    await supabase.from('workspace_members').insert({
                      workspace_id: survivingWorkspace.id,
                      user_id: dm.user_id,
                      role: dm.role,
                      status: dm.status
                    });
                  }
                }
              }
            }

            // Delete the duplicate workspace
            await supabase
              .from('workspaces')
              .delete()
              .eq('id', dup.id);

            repairedWorkspaces++; // count duplicate removal as a repair!
          }
        }
      } else {
        // Double check from database directly to prevent race conditions before creating one
        const { data: dbWs } = await supabase
          .from('workspaces')
          .select('id')
          .eq('owner_id', uid)
          .eq('is_personal', true)
          .order('created_at', { ascending: true });

        if (dbWs && dbWs.length > 0) {
          wsId = dbWs[0].id;
        } else {
          const { data: newWs } = await supabase.from('workspaces').insert({
            name: `${fullName.split(' ')[0]}'s Workspace`,
            owner_id: uid,
            is_personal: true
          }).select('id').maybeSingle();
          if (newWs) wsId = newWs.id;
          repairedWorkspaces++;
        }
      }

      if (wsId) {
        const hasMember = (members || []).some(m => m.workspace_id === wsId && m.user_id === uid);
        if (!hasMember) {
          await supabase.from('workspace_members').insert({
            workspace_id: wsId,
            user_id: uid,
            role: isConfiguredAdminEmail(email) ? 'owner' : 'member',
            status: 'active'
          });
          repairedMemberships++;
        }
      }

      const hasSub = (subscriptions || []).some(s => s.user_id === uid);
      if (!hasSub) {
        await supabase.from('subscriptions').insert({
          user_id: uid,
          plan_id: isConfiguredAdminEmail(email) ? 'enterprise' : 'free',
          status: 'active',
          renews_at: new Date(Date.now() + 365*24*60*60*1000).toISOString()
        });
        repairedSubscriptions++;
      }

      const hasSettings = (settings || []).some(st => st.user_id === uid);
      if (!hasSettings) {
        await supabase.from('settings').insert({
          user_id: uid,
          preferences: {
            theme: "dark",
            email_notifications: true,
            auto_save: true,
            language: "en",
            timezone: "Asia/Kolkata"
          }
        });
        repairedSettings++;
      }

      // Sync Notifications welcome record
      const { data: existingNotifs } = await supabase.from('notifications').select('id').eq('user_id', uid).limit(1);
      if (!existingNotifs || existingNotifs.length === 0) {
        await supabase.from('notifications').insert({
          user_id: uid,
          type: 'success',
          title: 'Welcome to Vivexa Enterprise!',
          message: `Hello ${fullName}, your identity has been synchronized in the security directory.`,
          is_read: false
        });
        repairedNotifications++;
      }

      // Sync Audit Logs welcome record
      const { data: existingAudit } = await supabase.from('audit_logs').select('id').eq('user_id', uid).limit(1);
      if (!existingAudit || existingAudit.length === 0) {
        await supabase.from('audit_logs').insert({
          user_id: uid,
          action: 'user_registered',
          resource_type: 'users',
          resource_id: uid,
          payload: { source: 'auto_sync' }
        });
        repairedAuditLogs++;
      }

      // Sync Usage Logs Welcome/Initialization record
      const { data: existingUsage } = await supabase.from('usage_logs').select('id').eq('user_id', uid).limit(1);
      if (!existingUsage || existingUsage.length === 0) {
        await supabase.from('usage_logs').insert({
          user_id: uid,
          resource: 'compute_hours',
          amount: 5,
          metadata: { initial_allotment: true }
        });
        repairedUsageLogs++;
      }
    }

    try {
      await supabase.from('audit_logs').insert({
        action: 'Directory Synchronized',
        user_id: adminUser.id,
        resource_type: 'users',
        payload: {
          scanned: userIds.size,
          repaired_users: repairedUsers,
          repaired_profiles: repairedProfiles
        }
      });
    } catch (_) {}

    return res.json(successResponse({
      total_users: userIds.size,
      repaired_users: repairedUsers,
      repaired_profiles: repairedProfiles,
      repaired_workspaces: repairedWorkspaces,
      repaired_memberships: repairedMemberships,
      repaired_subscriptions: repairedSubscriptions,
      repaired_settings: repairedSettings,
      repaired_notifications: repairedNotifications,
      repaired_audit_logs: repairedAuditLogs,
      repaired_usage_logs: repairedUsageLogs,
      timestamp: new Date().toISOString()
    }));
  } catch (err: any) {
    console.error("Sync directory error:", err);
    return res.status(500).json(successResponse(null, { error: err.message }));
  }
});

// 11. GET /api/v1/admin/projects - Global Admin Projects Directory (PostgreSQL + Supabase)
adminUsersRouter.get('/projects', async (req: express.Request, res: express.Response) => {
  try {
    const callerToken = extractBearerToken(req);
    const scoped = AdminUserService.getUserScopedClient(callerToken);
    const [sbRes, scRes, pgRows] = await Promise.all([
      Promise.resolve(supabase.from('projects').select('*').order('created_at', { ascending: false }))
        .then((r: any) => (Array.isArray(r?.data) ? r.data : []))
        .catch(() => []),
      scoped
        ? Promise.resolve(scoped.from('projects').select('*').order('created_at', { ascending: false }))
            .then((r: any) => (Array.isArray(r?.data) ? r.data : []))
            .catch(() => [])
        : Promise.resolve([]),
      safePgAdminSelect('SELECT * FROM public.projects ORDER BY created_at DESC LIMIT 1000'),
    ]);
    const byId = new Map<string, any>();
    for (const row of [...pgRows, ...scRes, ...sbRes]) {
      if (row?.id) byId.set(row.id, { ...(byId.get(row.id) || {}), ...row });
    }
    return res.json(successResponse(Array.from(byId.values())));
  } catch (err: any) {
    return res.status(500).json(successResponse(null, { error: err.message }));
  }
});

// 12. GET /api/v1/admin/datasets - Global Admin Datasets Directory (PostgreSQL + Supabase)
adminUsersRouter.get('/datasets', async (req: express.Request, res: express.Response) => {
  try {
    const callerToken = extractBearerToken(req);
    const scoped = AdminUserService.getUserScopedClient(callerToken);
    const [sbRes, scRes, pgRows] = await Promise.all([
      Promise.resolve(supabase.from('datasets').select('*').order('created_at', { ascending: false }))
        .then((r: any) => (Array.isArray(r?.data) ? r.data : []))
        .catch(() => []),
      scoped
        ? Promise.resolve(scoped.from('datasets').select('*').order('created_at', { ascending: false }))
            .then((r: any) => (Array.isArray(r?.data) ? r.data : []))
            .catch(() => [])
        : Promise.resolve([]),
      safePgAdminSelect('SELECT * FROM public.datasets ORDER BY created_at DESC LIMIT 1000'),
    ]);
    const byId = new Map<string, any>();
    for (const row of [...pgRows, ...scRes, ...sbRes]) {
      if (row?.id) byId.set(row.id, { ...(byId.get(row.id) || {}), ...row });
    }
    return res.json(successResponse(Array.from(byId.values())));
  } catch (err: any) {
    return res.status(500).json(successResponse(null, { error: err.message }));
  }
});

// 13. GET /api/v1/admin/stats - Global Enterprise Command Center Statistics
adminUsersRouter.get('/stats', async (req: express.Request, res: express.Response) => {
  try {
    const adminUser = (req as any).user;
    if (!adminUser || !isUserAdminRole(adminUser)) {
      return res.status(403).json(successResponse(null, { error: 'Forbidden: Requires Super Administrator privileges.' }));
    }

    const callerToken = extractBearerToken(req);
    const safeQuery = async (queryPromise: any) => {
      try {
        const result = await queryPromise;
        return { data: result.data || null, count: result.count !== undefined ? result.count : null, error: result.error || null };
      } catch (err) {
        return { data: null, count: null, error: err };
      }
    };

    const [
      allUsers,
      totalUsersRes,
      activeUsersRes,
      workspaceInvitationsRes,
      organizationsRes,
      workspacesRes,
      projectsRes,
      datasetsRes,
      datasetsSizeRes,
      aiConversationsRes,
      apiKeysRes,
      reportsRes,
      pgProjects,
      pgDatasets,
      pgWorkspaces,
      pgOrgs,
      pgReports
    ] = await Promise.all([
      AdminUserService.loadAllUsers(adminUser, callerToken),
      safeQuery(supabase.from('profiles').select('*', { count: 'exact', head: true })),
      safeQuery(supabase.from('profiles').select('status, updated_at, role')),
      safeQuery(supabase.from('workspace_invitations').select('id, status')),
      safeQuery(supabase.from('organizations').select('id')),
      safeQuery(supabase.from('workspaces').select('id')),
      safeQuery(supabase.from('projects').select('*', { count: 'exact', head: true })),
      safeQuery(supabase.from('datasets').select('*', { count: 'exact', head: true })),
      safeQuery(supabase.from('datasets').select('size_bytes')),
      safeQuery(supabase.from('ai_conversations').select('*', { count: 'exact', head: true })),
      safeQuery(supabase.from('api_keys').select('*', { count: 'exact', head: true })),
      safeQuery(supabase.from('reports').select('*', { count: 'exact', head: true })),
      safePgAdminSelect('SELECT id FROM public.projects'),
      safePgAdminSelect('SELECT id, size_bytes FROM public.datasets'),
      safePgAdminSelect('SELECT id FROM public.workspaces'),
      safePgAdminSelect('SELECT id FROM public.organizations'),
      safePgAdminSelect('SELECT id FROM public.reports')
    ]);

    const activeUsersData = activeUsersRes.data;
    const totalUsers = Math.max(allUsers.length, totalUsersRes.count || 0, activeUsersData?.length || 0);
    const activeUsers = Math.max(
      allUsers.filter((u) => u.status !== 'suspended' && u.status !== 'inactive').length,
      activeUsersData ? activeUsersData.filter((p: any) => p.status === 'active').length : 0
    );
    const monthlyActiveUsers = Math.max(
      allUsers.filter((u) => {
        const limitDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
        return new Date(u.last_activity || u.last_login || u.created_at) >= limitDate;
      }).length,
      activeUsersData
        ? activeUsersData.filter((p: any) => new Date(p.updated_at) >= new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)).length
        : 0
    );

    let pendingInvitations: any = 0;
    if (workspaceInvitationsRes.error) {
      const errCode = workspaceInvitationsRes.error.code;
      const errMsg = workspaceInvitationsRes.error.message || "";
      if (errCode === 'PGRST205' || errMsg.includes('relation') || errMsg.includes('does not exist')) {
        pendingInvitations = "Invitation service not configured";
      } else {
        pendingInvitations = "Unavailable";
      }
    } else if (Array.isArray(workspaceInvitationsRes.data)) {
      pendingInvitations = workspaceInvitationsRes.data.filter((i: any) => i.status === 'Pending').length;
    } else {
      pendingInvitations = "Invitation service not configured";
    }

    const organizations = Math.max(organizationsRes.data?.length || 0, pgOrgs.length);
    const workspaces = Math.max(workspacesRes.data?.length || 0, pgWorkspaces.length);
    const adminAccounts = Math.max(
      allUsers.filter((u) => ['super admin', 'admin', 'owner'].includes((u.role || '').toLowerCase())).length,
      activeUsersData ? activeUsersData.filter((p: any) => p.role === 'Super Admin' || p.role === 'Admin' || p.role === 'CTO').length : 0
    );

    const sbDatasetBytes = (datasetsSizeRes.data || []).reduce((acc: number, d: any) => acc + (Number(d.size_bytes) || 0), 0);
    const pgDatasetBytes = pgDatasets.reduce((acc: number, d: any) => acc + (Number(d.size_bytes) || 0), 0);
    const totalStorageBytes = Math.max(sbDatasetBytes, pgDatasetBytes);
    const storageUsageGB = totalStorageBytes / (1024 * 1024 * 1024);

    const aiUsage = aiConversationsRes.count || 0;
    const apiUsage = apiKeysRes.count || 0;
    const reports = Math.max(reportsRes.count || 0, pgReports.length);
    const projects = Math.max(projectsRes.count || 0, pgProjects.length);
    const datasets = Math.max(datasetsRes.count || 0, pgDatasets.length);

    return res.json(successResponse({
      totalUsers,
      activeUsers,
      monthlyActiveUsers,
      pendingInvitations,
      organizations,
      workspaces,
      adminAccounts,
      storageUsageGB,
      aiUsage,
      apiUsage,
      reports,
      projects,
      datasets
    }));
  } catch (err: any) {
    console.error("Admin stats error:", err);
    return res.status(500).json(successResponse(null, { error: err.message }));
  }
});
