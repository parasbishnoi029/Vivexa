import express from 'express';
import { createClient } from '@supabase/supabase-js';
import { sendEmail } from '../emailService';
import { isUserAdmin } from '../utils/rbac';
import { PurePostgresStore, shouldUsePurePostgresMode } from '../services/purePostgresStore';

export const sharingRouter = express.Router();

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
const supabase = createClient(supabaseUrl || 'https://placeholder.supabase.co', supabaseKey || 'placeholder');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function getTrustedShareOrigin(req: express.Request): string {
  const envUrl = process.env.PUBLIC_APP_URL || process.env.APP_URL || process.env.VITE_APP_URL;
  if (envUrl && /^https?:\/\//i.test(envUrl)) {
    try {
      return new URL(envUrl).origin;
    } catch (_) {}
  }
  const rawFwdHost = typeof req.headers['x-forwarded-host'] === 'string'
    ? req.headers['x-forwarded-host'].split(',')[0].trim()
    : '';
  const rawHost = rawFwdHost || (req.get('host') || 'localhost:3000').trim();
  const safeHost = /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(rawHost) ? rawHost : 'localhost:3000';
  const rawProto = typeof req.headers['x-forwarded-proto'] === 'string'
    ? req.headers['x-forwarded-proto'].split(',')[0].trim().toLowerCase()
    : req.protocol;
  const safeProto = rawProto === 'https' ? 'https' : 'http';
  return `${safeProto}://${safeHost}`;
}

async function userCanShareResource(user: any, resource: { owner_id?: string; user_id?: string; workspace_id?: string }): Promise<boolean> {
  if (!user) return false;
  if (isUserAdmin(user)) return true;
  if (resource.owner_id && resource.owner_id === user.id) return true;
  if (resource.user_id && resource.user_id === user.id) return true;
  if (resource.workspace_id) {
    const { data: membership } = await supabase
      .from('workspace_members')
      .select('id')
      .eq('workspace_id', resource.workspace_id)
      .eq('user_id', user.id)
      .eq('status', 'active')
      .maybeSingle();
    if (membership) return true;
  }
  return false;
}

function successResponse(data: any, error: any = null) {
  if (error) {
    return { success: false, error: typeof error === 'string' ? error : error.message || 'Error occurred' };
  }
  return { success: true, data };
}

// Share Project Route
sharingRouter.post('/projects/:id/share', async (req, res) => {
  try {
    const user = (req as any).user;
    if (!user) return res.status(401).json(successResponse(null, { error: 'Unauthorized' }));
    const { id } = req.params;
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';

    if (!EMAIL_RE.test(rawEmail)) {
      return res.status(400).json(successResponse(null, { error: 'Valid email address is required' }));
    }

    let project: any = null;
    if (shouldUsePurePostgresMode(user.id)) {
      project = await PurePostgresStore.getProject(id);
    } else {
      const { data, error: pErr } = await supabase
        .from('projects')
        .select('*')
        .eq('id', id)
        .maybeSingle();
      if (!pErr) project = data;
    }

    if (!project) {
      return res.status(404).json(successResponse(null, { error: 'Project not found' }));
    }

    const authorized = await userCanShareResource(user, project);
    if (!authorized) {
      return res.status(403).json(successResponse(null, { error: 'Forbidden: You do not have permission to share this project.' }));
    }

    const cleanOrigin = getTrustedShareOrigin(req);
    const projectUrl = `${cleanOrigin}/workspace/projects/${encodeURIComponent(String(project.id))}`;

    const emailResult = await sendEmail({
      recipient: rawEmail,
      template: 'project_shared',
      subject: `Project Access Shared: "${project.name}" on Vivexa`,
      data: {
        project_name: project.name,
        project_url: projectUrl
      }
    });

    if (!emailResult.success) {
      return res.status(500).json(successResponse(null, { error: `Email delivery failed: ${emailResult.error}` }));
    }

    if (shouldUsePurePostgresMode(user.id)) {
      await PurePostgresStore.appendAuditLog({
        user_id: user.id,
        user_email: user.email || null,
        action: 'PROJECT_SHARED',
        resource_type: 'PROJECT',
        resource_id: id,
        metadata: { shared_with: rawEmail },
      });
    } else {
      await supabase.from('audit_logs').insert({
        user_id: user.id,
        action: 'PROJECT_SHARED',
        resource_type: 'PROJECT',
        resource_id: id,
        payload: { shared_with: rawEmail }
      });
    }

    return res.json(successResponse({ message: `Project successfully shared with ${rawEmail}.` }));
  } catch (err: any) {
    console.error('[PROJECTS API] Share project error:', err);
    return res.status(500).json(successResponse(null, { error: err.message || 'Internal Server Error' }));
  }
});

// Share Dataset Route
sharingRouter.post('/datasets/:id/share', async (req, res) => {
  try {
    const user = (req as any).user;
    if (!user) return res.status(401).json(successResponse(null, { error: 'Unauthorized' }));
    const { id } = req.params;
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';

    if (!EMAIL_RE.test(rawEmail)) {
      return res.status(400).json(successResponse(null, { error: 'Valid email address is required' }));
    }

    let dataset: any = null;
    if (shouldUsePurePostgresMode(user.id)) {
      dataset = await PurePostgresStore.getDataset(id);
    } else {
      const { data, error: dErr } = await supabase
        .from('datasets')
        .select('*')
        .eq('id', id)
        .maybeSingle();
      if (!dErr) dataset = data;
    }

    if (!dataset) {
      return res.status(404).json(successResponse(null, { error: 'Dataset not found' }));
    }

    const authorized = await userCanShareResource(user, dataset);
    if (!authorized) {
      return res.status(403).json(successResponse(null, { error: 'Forbidden: You do not have permission to share this dataset.' }));
    }

    const cleanOrigin = getTrustedShareOrigin(req);
    const datasetUrl = `${cleanOrigin}/workspace/datasets/${encodeURIComponent(String(dataset.id))}`;

    const emailResult = await sendEmail({
      recipient: rawEmail,
      template: 'dataset_shared',
      subject: `Dataset Access Shared: "${dataset.name}" on Vivexa`,
      data: {
        dataset_name: dataset.name,
        dataset_type: dataset.type?.toUpperCase() || 'CSV',
        dataset_url: datasetUrl
      }
    });

    if (!emailResult.success) {
      return res.status(500).json(successResponse(null, { error: `Dataset sharing email delivery failed: ${emailResult.error}` }));
    }

    if (shouldUsePurePostgresMode(user.id)) {
      await PurePostgresStore.appendAuditLog({
        user_id: user.id,
        user_email: user.email || null,
        action: 'DATASET_SHARED',
        resource_type: 'DATASET',
        resource_id: id,
        metadata: { shared_with: rawEmail },
      });
    } else {
      await supabase.from('audit_logs').insert({
        user_id: user.id,
        action: 'DATASET_SHARED',
        resource_type: 'DATASET',
        resource_id: id,
        payload: { shared_with: rawEmail }
      });
    }

    return res.json(successResponse({ message: `Dataset successfully shared with ${rawEmail}.` }));
  } catch (err: any) {
    console.error('[DATASETS API] Share dataset error:', err);
    return res.status(500).json(successResponse(null, { error: err.message || 'Internal Server Error' }));
  }
});
