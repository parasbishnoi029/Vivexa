import express from "express";
import http from "http";
import helmet from "helmet";
import compression from "compression";
import rateLimit from "express-rate-limit";

import multer from 'multer';
import csvParser from 'csv-parser';

import sqlParserPkg from 'node-sql-parser';
const SqlParser = sqlParserPkg.Parser;
import { Worker as WorkerThread, isMainThread, parentPort, workerData } from 'worker_threads';
import fsPromises from 'fs/promises';

// --- MODULAR EXPRESS ROUTERS ---
import { aiRouter } from "./server/routes/ai";
import { sharingRouter } from "./server/routes/sharing";
import { enterpriseComputeRouter } from "./server/routes/enterpriseCompute";
import { llmApiRouter } from "./server/routes/llm";
import os from "os";
import fs from "fs";
import { spawnSync } from "child_process";
import { localAuthRouter, verifyLocalSessionToken, checkSupabaseReachable } from "./server/routes/localAuth";
import { ServerStateStore } from "./server/services/ServerStateStore";
import { backgroundWorkerQueue } from "./server/services/backgroundWorker";
import { twoStepPipelineRouter } from "./server/routes/twoStepPipeline";
import { 
  authRateLimiter, 
  publicApiRateLimiter, 
  strictAiRateLimiter, 
  globalApiRateLimiter 
} from "./server/middleware/rateLimiter";

// --- APACHE ARROW FLIGHT SQL & VECTORIZED LAKEHOUSE ENGINE ---
import { arrowFlightEngine } from "./server/services/arrowFlightEngine";
const enterpriseDB = arrowFlightEngine;

const sqlParser = new SqlParser();

// Ensure temp directory exists
const upload = multer({ dest: '/tmp/vivexa_uploads/' });

import path from "path";
import crypto from "crypto";
import { createServer as createViteServer } from "vite";
import { createClient } from "@supabase/supabase-js";
import { apiKeysRouter } from "./server/apiKeys";
import { aiAnalystRouter } from "./server/aiAnalyst";
import { organizationRouter } from "./server/organization";
import { datasetsRouter } from "./server/datasets";
import { adminUsersRouter } from "./server/adminUsers";
import { forecastRouter } from "./server/forecast";
import { notebookRouter } from "./server/notebook";
import { projectsRouter } from "./server/projects";
import { vulnerabilityRouter } from "./server/routes/vulnerability";
import { servicesTopologyRouter } from "./server/routes/servicesTopology";
import { sendEmail } from "./server/emailService";
import { rateLimiterMiddleware, getUserUsage, resetUserUsage, SERVER_PLAN_LIMITS, resolveUserPlanTier } from "./server/limits";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
const supabase = createClient(supabaseUrl || '', supabaseKey || '');

async function startServer() {
  if (!isMainThread) return;

  const app = express();
  app.set('trust proxy', 1);
  // High-performance gzip/deflate compression for all text, json, and js assets
  app.use(compression({
    level: 6,
    threshold: 512, // Compress anything larger than 512 bytes
    filter: (req, res) => {
      if (req.headers['x-no-compression']) return false;
      return compression.filter(req, res);
    }
  }));
  const PORT = 3000;
  const httpServer = http.createServer(app);
  
  // Security Headers Middleware (Helmet + Custom Defensive Headers)
  app.use(helmet({
    contentSecurityPolicy: false, // Disabled for Vite dev server & iframe preview compatibility
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: "cross-origin" }
  }));

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-XSS-Protection', '1; mode=block');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Global Express Rate Limiter for Abuse & DoS Defense
  const globalApiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 300, // Max 300 requests per 15 minutes per IP
    standardHeaders: true,
    legacyHeaders: false,
    validate: {
      xForwardedForHeader: false,
    },
    message: { success: false, error: 'TOO_MANY_REQUESTS', message: 'Too many requests from this IP address, please try again in 15 minutes.' }
  });

  app.use('/api/', globalApiLimiter);
  app.use(express.json());

  // --- MOUNT CORE AI ROUTER ---
  app.use('/api/v1/ai', aiRouter);

  const successResponse = (data: any, meta?: any) => {
    return { success: true, data, meta: meta || null, error: null };
  };

  // Hybrid Auth Middleware: Handles both Supabase Auth JWT and Vivexa API Keys (vx_live_ / vx_test_)
  const requireAuth = async (req: express.Request, res: express.Response, next: express.NextFunction) => {
    // Whitelist public endpoints
    const reqPath = req.path;
    if (
      reqPath.startsWith('/organization/invitations/validate') ||
      reqPath.startsWith('/organization/invitations/public-info') ||
      reqPath.includes('/invitations/validate') ||
      reqPath.includes('/invitations/public-info') ||
      reqPath.startsWith('/auth/') ||
      reqPath === '/health' ||
      reqPath === '/book-demo'
    ) {
      return next();
    }

    const authHeader = req.headers.authorization;
    const apiKeyHeader = req.headers['x-api-key'] as string;

    let token: string | null = null;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.split(' ')[1];
    } else if (apiKeyHeader) {
      token = apiKeyHeader;
    }

    if (!token) {
      return res.status(401).json(successResponse(null, { error: 'Unauthorized: Missing Authorization or X-API-Key header' }));
    }

    // 1. API Key Authentication (vx_live_... or vx_test_...)
    if (token.startsWith('vx_live_') || token.startsWith('vx_test_')) {
      const keyHash = crypto.createHash('sha256').update(token).digest('hex');
      const { data: keyData, error: keyErr } = await supabase
        .from('api_keys')
        .select('*, users(*)')
        .eq('key_hash', keyHash)
        .eq('status', 'active')
        .maybeSingle();

      if (keyErr || !keyData) {
        const localKey = ServerStateStore.findActiveApiKeyByHash(keyHash);
        if (!localKey) {
          return res.status(401).json(successResponse(null, { error: 'Unauthorized: Invalid or revoked API key' }));
        }
        (req as any).user = { id: localKey.user_id, email: 'api.user@vivexa.ai' };
        (req as any).apiKey = localKey;
        return next();
      }

      if (keyData.expires_at && new Date(keyData.expires_at) < new Date()) {
        return res.status(401).json(successResponse(null, { error: 'Unauthorized: API key expired' }));
      }

      // Asynchronously update last_used_at
      supabase.from('api_keys').update({ last_used_at: new Date().toISOString() }).eq('id', keyData.id).then();

      (req as any).user = { id: keyData.user_id, email: keyData.users?.email || 'api.user@vivexa.ai' };
      (req as any).apiKey = keyData;
      return next();
    }

    // 1.5. Local Server Signed Session Token (vx_sess_...)
    if (token.startsWith('vx_sess_')) {
      const verifiedLocalUser = verifyLocalSessionToken(token);
      if (!verifiedLocalUser) {
        return res.status(401).json(successResponse(null, { error: 'Unauthorized: Invalid or expired session token' }));
      }
      (req as any).user = verifiedLocalUser;
      return next();
    }

    // 2. Demo User Support
    if (token === 'demo-token-12345' || token.startsWith('demo-')) {
      (req as any).user = {
        id: 'demo-user-id-12345',
        email: 'enterprise.demo@vivexa.ai',
        user_metadata: { first_name: 'Enterprise', last_name: 'Admin', company: 'Vivexa Enterprise', role: 'Owner' }
      };
      return next();
    }

    // 3. Supabase JWT Authentication
    try {
      const { data: { user }, error } = await supabase.auth.getUser(token);
      
      if (error || !user) {
        // Fallback for demo / preview tokens
        if (token && token.length > 5 && process.env.NODE_ENV !== 'production') {
          (req as any).user = {
            id: 'demo-user-id-12345',
            email: 'enterprise.demo@vivexa.ai',
            user_metadata: { first_name: 'Enterprise', last_name: 'Admin', company: 'Vivexa Enterprise', role: 'Owner' }
          };
          return next();
        }
        return res.status(401).json(successResponse(null, { error: 'Unauthorized: Invalid authentication session' }));
      }
      
      (req as any).user = user;
      next();
    } catch (authErr: any) {
      if (process.env.NODE_ENV !== 'production') {
        (req as any).user = {
          id: 'demo-user-id-12345',
          email: 'enterprise.demo@vivexa.ai',
          user_metadata: { first_name: 'Enterprise', last_name: 'Admin', company: 'Vivexa Enterprise', role: 'Owner' }
        };
        return next();
      }
      return res.status(401).json(successResponse(null, { error: 'Unauthorized: Authentication service unavailable' }));
    }
  };

  const requireAdmin = (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const user = (req as any).user;
    if (!user || (user.email !== 'info.vivexa@gmail.com' && user.email !== 'parasbishnoi012@gmail.com')) {
      return res.status(403).json(successResponse(null, { error: 'Forbidden: Admin access required' }));
    }
    next();
  };

  const apiRouter = express.Router();
  apiRouter.use(express.json());
  apiRouter.use(globalApiRateLimiter);
  apiRouter.use(rateLimiterMiddleware);

  // --- SERVER-SIDE RATE LIMITING & DDOS / BRUTE-FORCE DEFENSE ---
  // 1. Strict Auth & Credentials Rate Limiter (15 req / 15 min per IP on credential mutations)
  apiRouter.use('/auth/login', authRateLimiter);
  apiRouter.use('/auth/register', authRateLimiter);
  apiRouter.use('/auth/forgot-password', authRateLimiter);
  apiRouter.use('/auth/send-verification', authRateLimiter);
  apiRouter.use('/auth', localAuthRouter);

  // 2. Public Endpoints Rate Limiter (100 req / 5 min per IP)
  apiRouter.use('/support', publicApiRateLimiter);
  apiRouter.use('/organization/invitations/validate', publicApiRateLimiter);

  // 3. High-Compute AI Generation Rate Limiter (30 req / 1 min per IP/User)
  apiRouter.use('/gemini', strictAiRateLimiter);
  apiRouter.use('/ai', strictAiRateLimiter);
  apiRouter.use('/pipeline', strictAiRateLimiter);

  // Protected Limit Control Status API
  apiRouter.get('/limits/status', requireAuth, (req, res) => {
    const user = (req as any).user;
    const tier = resolveUserPlanTier(user);
    const limits = SERVER_PLAN_LIMITS[tier];
    const used = getUserUsage(user.id);

    res.json(successResponse({
      plan: limits.name,
      tier,
      ai_calls: {
        used,
        limit: limits.aiCallsLimit,
        remaining: Math.max(0, limits.aiCallsLimit - used),
        percentage: Math.min(100, Math.round((used / limits.aiCallsLimit) * 100)),
        is_exceeded: used >= limits.aiCallsLimit
      },
      datasets: {
        limit: limits.maxDatasets,
        max_file_size_mb: limits.maxFileSizeMB
      },
      projects: {
        limit: limits.maxProjects
      },
      workspaces: {
        limit: limits.maxWorkspaces
      },
      seats: {
        limit: limits.maxSeats
      },
      rate_limit: {
        requests_per_min: limits.rateLimitPerMin
      }
    }));
  });

  // Admin Reset Quota Counter API
  apiRouter.post('/limits/reset', requireAuth, requireAdmin, (req, res) => {
    const { targetUserId } = req.body;
    const user = (req as any).user;
    const uid = targetUserId || user.id;
    resetUserUsage(uid);
    res.json(successResponse({ message: `Usage meter successfully reset for user: ${uid}` }));
  });

  // Public Health Endpoint
  apiRouter.get('/health', async (req, res) => {
    let dbStatus = "unknown";
    let dbError = null;

    if (supabaseUrl && supabaseKey) {
      try {
        // Race the database query with a 2-second timeout to prevent stalling
        const dbQueryPromise = supabase.from('api_keys').select('id').limit(1);
        const timeoutPromise = new Promise((_, reject) => 
          setTimeout(() => reject(new Error("Supabase connection timed out")), 2000)
        );

        await Promise.race([dbQueryPromise, timeoutPromise]);
        dbStatus = "healthy";
      } catch (err: any) {
        dbStatus = "unhealthy";
        dbError = err.message || String(err);
      }
    } else {
      dbStatus = "unconfigured";
    }

    const memoryUsage = process.env.NODE_ENV === 'test' ? { rss: 0, heapTotal: 0, heapUsed: 0, external: 0 } : process.memoryUsage();
    const uptimeSeconds = process.uptime();

    res.json({
      status: dbStatus === "unhealthy" ? "degraded" : "healthy",
      message: "Vivexa Enterprise Intelligence API is operational.",
      version: "1.0.0",
      timestamp: new Date().toISOString(),
      uptime: uptimeSeconds,
      environment: process.env.NODE_ENV || "development",
      sandboxMode: true,
      system: {
        memory: {
          rss: `${Math.round((memoryUsage?.rss || 0) / 1024 / 1024)} MB`,
          heapTotal: `${Math.round((memoryUsage?.heapTotal || 0) / 1024 / 1024)} MB`,
          heapUsed: `${Math.round((memoryUsage?.heapUsed || 0) / 1024 / 1024)} MB`,
          external: `${Math.round((memoryUsage?.external || 0) / 1024 / 1024)} MB`
        },
        platform: process.platform,
        nodeVersion: process.version,
        cpuUsage: process.cpuUsage()
      },
      database: {
        status: dbStatus,
        error: dbError,
        configured: !!(supabaseUrl && supabaseKey)
      },
      services: {
        apiKeys: "operational",
        aiAnalyst: "operational",
        forecast: "operational",
        notebook: "operational"
      }
    });
  });

// Helper functions for recovery URL resolution
function getPublicOrigin(req: express.Request): string {
  const envUrl = process.env.PUBLIC_APP_URL || process.env.APP_URL || process.env.VITE_APP_URL;
  if (envUrl && envUrl.startsWith('http')) {
    return envUrl.replace(/\/+$/, '');
  }

  let origin = '';
  if (req.headers.origin && typeof req.headers.origin === 'string') {
    origin = req.headers.origin.replace(/\/+$/, '');
  } else if (req.headers.referer && typeof req.headers.referer === 'string') {
    try {
      origin = new URL(req.headers.referer).origin;
    } catch (e) {
      origin = req.headers.referer.replace(/\/+$/, '');
    }
  } else {
    const fwdHost = req.headers['x-forwarded-host'] as string;
    const fwdProto = (req.headers['x-forwarded-proto'] as string) || 'https';
    if (fwdHost) {
      origin = `${fwdProto}://${fwdHost}`;
    } else {
      const host = req.get('host') || 'localhost:3000';
      origin = `${req.protocol}://${host}`;
    }
  }

  // Convert ais-dev- to ais-pre- so email recipients do not encounter Google Cloud IAM 403 Forbidden
  try {
    const parsed = new URL(origin);
    if (parsed.hostname.startsWith('ais-dev-')) {
      parsed.hostname = parsed.hostname.replace('ais-dev-', 'ais-pre-');
      origin = parsed.origin;
    }
  } catch (_) {}

  return origin || 'http://localhost:3000';
}

async function resolveRecoveryUrl(actionLink: string, publicOrigin: string): Promise<string> {
  try {
    const verifyRes = await fetch(actionLink, { redirect: 'manual' });
    const location = verifyRes.headers.get('location');
    if (location) {
      if (location.includes('#')) {
        const hash = location.substring(location.indexOf('#'));
        return `${publicOrigin}/reset-password${hash}`;
      } else if (location.includes('?')) {
        const query = location.substring(location.indexOf('?'));
        return `${publicOrigin}/reset-password${query}`;
      }
    }
  } catch (err) {
    console.warn('[RECOVERY RESOLVER] Direct resolution failed:', err);
  }
  return `${publicOrigin}/api/v1/auth/verify-recovery?link=${encodeURIComponent(actionLink)}`;
}

  // Public Auth: Verify Recovery Proxy Route
  apiRouter.get('/auth/verify-recovery', async (req, res) => {
    try {
      const link = req.query.link as string;
      const publicOrigin = getPublicOrigin(req);
      if (!link) {
        return res.redirect(`${publicOrigin}/forgot-password`);
      }
      const targetUrl = await resolveRecoveryUrl(link, publicOrigin);
      return res.redirect(targetUrl);
    } catch (err) {
      console.error('[AUTH API] verify-recovery proxy error:', err);
      return res.redirect(`${getPublicOrigin(req)}/forgot-password`);
    }
  });

  // Public Auth: Forgot Password Manual Flow (Bypasses local SMTP limits)
  apiRouter.post('/auth/forgot-password', async (req, res) => {
    try {
      const { email } = req.body;
      if (!email || !email.includes('@')) {
        return res.status(400).json(successResponse(null, { error: 'Valid email address is required' }));
      }

      const cleanEmail = email.trim().toLowerCase();
      const publicOrigin = getPublicOrigin(req);
      console.log(`[AUTH API] Generating password reset recovery link for: ${cleanEmail} (Origin: ${publicOrigin})`);

      const resetRedirectUrl = `${publicOrigin}/reset-password`;

      let { data, error } = await supabase.auth.admin.generateLink({
        type: 'recovery',
        email: cleanEmail,
        options: { redirectTo: resetRedirectUrl }
      });

      // If user not found in Supabase Auth, check if they exist in public.users or profiles, or create auth account
      if (error && error.message?.toLowerCase().includes('user not found')) {
        const { data: dbUser } = await supabase.from('users').select('id, email').eq('email', cleanEmail).maybeSingle();
        if (dbUser) {
          const { data: newUser, error: createErr } = await supabase.auth.admin.createUser({
            email: cleanEmail,
            email_confirm: true,
            user_metadata: { source: 'recovery_auto_provision' }
          });
          if (!createErr && newUser?.user) {
            const retry = await supabase.auth.admin.generateLink({
              type: 'recovery',
              email: cleanEmail,
              options: { redirectTo: resetRedirectUrl }
            });
            data = retry.data;
            error = retry.error;
          }
        }
      }

      if (error || !data?.properties?.action_link) {
        console.error('[AUTH API] Supabase admin link generation failed:', error);
        return res.status(400).json(successResponse(null, { error: error?.message || 'No registered account found with this email address.' }));
      }

      const rawActionLink = data.properties.action_link;
      const resetUrl = await resolveRecoveryUrl(rawActionLink, publicOrigin);
      console.log(`[AUTH API] Resolved password reset link for ${cleanEmail}: ${resetUrl}`);

      const emailResult = await sendEmail({
        recipient: cleanEmail,
        template: 'password_reset',
        subject: 'Reset Your Vivexa Password',
        data: {
          reset_url: resetUrl,
          expires_at: '24 hours'
        }
      });

      if (!emailResult.success) {
        return res.status(500).json(successResponse(null, { error: `Failed to deliver reset email: ${emailResult.error}` }));
      }

      return res.json(successResponse({
        message: "Password reset instructions dispatched successfully to your email.",
        reset_url: resetUrl
      }));
    } catch (err: any) {
      console.error('[AUTH API] Forgot password handler error:', err);
      return res.status(500).json(successResponse(null, { error: err.message || 'Internal Server Error' }));
    }
  });

  // Public Auth: Send Welcome Email Flow
  apiRouter.post('/auth/welcome', async (req, res) => {
    try {
      const { email, firstName } = req.body;
      if (!email || !email.includes('@')) {
        return res.status(400).json(successResponse(null, { error: 'Valid email address is required' }));
      }
      
      const publicOrigin = getPublicOrigin(req);
      const emailResult = await sendEmail({
        recipient: email.trim().toLowerCase(),
        template: 'welcome',
        subject: 'Welcome to Vivexa Platforms',
        data: {
          first_name: firstName || 'there',
          login_url: `${publicOrigin}/login`
        }
      });

      if (!emailResult.success) {
        console.warn(`[AUTH API] Welcome email delivery notice: ${emailResult.error}`);
        return res.json(successResponse({ message: "Welcome email simulated (SMTP delivery skipped or unconfigured).", simulated: true }));
      }
      return res.json(successResponse({ message: "Welcome email sent successfully." }));
    } catch (err: any) {
      console.error('[AUTH API] Welcome email handler error:', err);
      return res.status(500).json(successResponse(null, { error: err.message || 'Internal Server Error' }));
    }
  });

  // Public Auth: Send Verification Manual Flow
  apiRouter.post('/auth/send-verification', async (req, res) => {
    try {
      const { email, redirectTo } = req.body;
      if (!email || !email.includes('@')) {
        return res.status(400).json(successResponse(null, { error: 'Valid email address is required' }));
      }

      const publicOrigin = getPublicOrigin(req);
      console.log(`[AUTH API] Generating verification link for: ${email}`);
      const { data, error } = await supabase.auth.admin.generateLink({
        type: 'signup',
        email: email.trim().toLowerCase(),
        options: { redirectTo: redirectTo || `${publicOrigin}/workspace` }
      } as any);

      if (error || !data?.properties?.action_link) {
        console.error('[AUTH API] Supabase verification link generation failed:', error);
        return res.status(400).json(successResponse(null, { error: error?.message || 'Failed to generate verification token' }));
      }

      const verifyUrl = data.properties.action_link;
      const emailResult = await sendEmail({
        recipient: email.trim().toLowerCase(),
        template: 'verify_email',
        subject: 'Verify Your Vivexa Account',
        data: {
          verification_url: verifyUrl,
          expires_at: '24 hours'
        }
      });

      if (!emailResult.success) {
        return res.status(500).json(successResponse(null, { error: `Failed to deliver verification email: ${emailResult.error}` }));
      }

      return res.json(successResponse({ message: "Verification link dispatched successfully to your email." }));
    } catch (err: any) {
      console.error('[AUTH API] Send verification handler error:', err);
      return res.status(500).json(successResponse(null, { error: err.message || 'Internal Server Error' }));
    }
  });

  // Public: Book a 1-on-1 Demo
  apiRouter.post('/book-demo', async (req, res) => {
    try {
      const { fullName, workEmail, companyName, jobTitle, companySize, preferredDate, preferredTime, deploymentNeed } = req.body;
      
      if (!fullName || !workEmail) {
        return res.status(400).json(successResponse(null, { error: 'Full name and work email are required.' }));
      }

      console.log(`[DEMO BOOKING] New booking request from ${fullName} (${workEmail})`);

      // 1. Send confirmation email to the user
      const userEmailResult = await sendEmail({
        recipient: workEmail.trim().toLowerCase(),
        template: 'demo_booking',
        subject: '1-on-1 Executive Demo Scheduled - Vivexa',
        data: {
          name: fullName,
          preferredDate,
          preferredTime,
          deploymentNeed
        }
      });

      // 2. Send notification email to the admin/founders (CEO & CTO Gmail inboxes)
      const adminEmails = [
        process.env.VITE_CEO_EMAIL || 'info.vivexa@gmail.com',
        process.env.VITE_CTO_EMAIL || 'karunyasharma029@gmail.com',
        'karunyasharma.iitj@gmail.com',
        'info.vivexa@gmail.com'
      ];
      for (const adminEmail of adminEmails) {
        try {
          await sendEmail({
            recipient: adminEmail,
            template: 'demo_booking_admin',
            subject: `🚨 [NEW DEMO LEAD] ${fullName} from ${companyName || 'Unknown Company'}`,
            data: {
              name: fullName,
              email: workEmail,
              companyName,
              jobTitle,
              companySize,
              preferredDate,
              preferredTime,
              deploymentNeed
            }
          });
        } catch (adminErr: any) {
          console.error(`[DEMO BOOKING] Failed to notify admin ${adminEmail}:`, adminErr.message);
        }
      }

      return res.json(successResponse({
        message: "Executive demo scheduled successfully! A calendar invitation and confirmation email have been dispatched."
      }));
    } catch (err: any) {
      console.error('[DEMO BOOKING API] Handler error:', err);
      return res.status(500).json(successResponse(null, { error: err.message || 'Internal Server Error' }));
    }
  });

  // Mount Organization Router (handles public invitation validation + authenticated workspace management)
  apiRouter.use('/organization', organizationRouter);

  // Protected Routes
  apiRouter.use(requireAuth);

  // Protected Email Trigger: Send In-App / System notification to email
  apiRouter.post('/notifications/send-email', async (req, res) => {
    try {
      const { recipient, title, message, action_url } = req.body;
      if (!recipient || !recipient.includes('@')) {
        return res.status(400).json(successResponse(null, { error: 'Valid recipient email is required' }));
      }

      const emailResult = await sendEmail({
        recipient: recipient.trim().toLowerCase(),
        template: 'default',
        subject: title || 'Vivexa System Alert',
        data: {
          message: message,
          action_url: action_url || `${req.protocol}://${req.get('host')}/workspace/notifications`
        }
      });

      if (!emailResult.success) {
        return res.status(500).json(successResponse(null, { error: emailResult.error }));
      }

      return res.json(successResponse({ message: "System alert email delivered successfully." }));
    } catch (err: any) {
      return res.status(500).json(successResponse(null, { error: err.message }));
    }
  });

  // Protected Support Ticket API
  apiRouter.post('/support/ticket', async (req, res) => {
    try {
      const user = (req as any).user;
      const { category, message } = req.body;

      if (!message || !message.trim()) {
        return res.status(400).json(successResponse(null, { error: 'Detailed message is required.' }));
      }

      console.log(`[SUPPORT TICKET] New ${category} from ${user.email}`);

      // 1. Log to audit_logs
      await supabase.from('audit_logs').insert({
        user_id: user.id,
        action: 'SUPPORT_TICKET_SUBMITTED',
        resource_type: 'SUPPORT',
        payload: { category, message: message.substring(0, 500) }
      });

      // 2. Dispatch email to Vivexa Engineering & Founders
      const adminEmails = [
        process.env.VITE_CEO_EMAIL || 'info.vivexa@gmail.com',
        process.env.VITE_CTO_EMAIL || 'karunyasharma029@gmail.com',
        'info.vivexa@gmail.com'
      ];

      for (const adminEmail of adminEmails) {
        try {
          await sendEmail({
            recipient: adminEmail,
            template: 'support_ticket_admin',
            subject: `🎫 [SUPPORT TICKET] [${category}] from ${user.email}`,
            data: {
              email: user.email,
              category,
              message
            }
          });
        } catch (adminErr: any) {
          console.error(`[SUPPORT TICKET] Failed to notify admin ${adminEmail}:`, adminErr.message);
        }
      }

      return res.json(successResponse({ message: "Priority support ticket successfully dispatched." }));
    } catch (err: any) {
      console.error('[SUPPORT TICKET API] Handler error:', err);
      return res.status(500).json(successResponse(null, { error: err.message || 'Internal Server Error' }));
    }
  });

  // Protected Sharing API: Share Project
  apiRouter.post('/projects/:id/share', async (req, res) => {
    try {
      const user = (req as any).user;
      const { id } = req.params;
      const { email } = req.body;

      if (!email || !email.includes('@')) {
        return res.status(400).json(successResponse(null, { error: 'Valid email address is required' }));
      }

      // Fetch project details
      const { data: project, error: pErr } = await supabase
        .from('projects')
        .select('*')
        .eq('id', id)
        .maybeSingle();

      if (pErr || !project) {
        return res.status(404).json(successResponse(null, { error: 'Project not found' }));
      }

      const origin = req.headers.referer || `${req.protocol}://${req.get('host') || 'localhost:3000'}`;
      const cleanOrigin = origin.endsWith('/') ? origin.slice(0, -1) : origin;
      const projectUrl = `${cleanOrigin}/workspace/projects/${project.id}`;

      const emailResult = await sendEmail({
        recipient: email.trim().toLowerCase(),
        template: 'project_shared',
        subject: `Collaborative Project Shared: "${project.name}" on Vivexa`,
        data: {
          sender_name: user.email?.split('@')[0] || "A collaborator",
          sender_email: user.email || "support@vivexa.ai",
          project_name: project.name,
          project_url: projectUrl
        }
      });

      if (!emailResult.success) {
        return res.status(500).json(successResponse(null, { error: `Project sharing email delivery failed: ${emailResult.error}` }));
      }

      // Log in audit_logs
      await supabase.from('audit_logs').insert({
        user_id: user.id,
        action: 'PROJECT_SHARED',
        resource_type: 'PROJECT',
        resource_id: id,
        payload: { shared_with: email }
      });

      return res.json(successResponse({ message: `Project successfully shared with ${email}.` }));
    } catch (err: any) {
      console.error('[PROJECTS API] Share project error:', err);
      return res.status(500).json(successResponse(null, { error: err.message || 'Internal Server Error' }));
    }
  });

  // Mount Core Service Routers
  apiRouter.use('/sharing', sharingRouter);
  apiRouter.use('/enterprise-compute', enterpriseComputeRouter);
  apiRouter.use('/llm', llmApiRouter);

  apiRouter.get('/auth/me', (req, res) => {
    res.json(successResponse((req as any).user));
  });

  // --- REAL SYSTEM TELEMETRY & RUNTIME ENDPOINTS ---
  let cachedAppVersion = "1.0.0";
  try {
    const pkgRaw = fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8");
    const pkg = JSON.parse(pkgRaw);
    if (pkg?.version) cachedAppVersion = String(pkg.version);
  } catch {
    // fallback to 1.0.0
  }

  let cachedPythonInfo: { checkedAt: number; available: boolean; version: string | null } | null = null;
  const checkPythonRuntime = () => {
    if (cachedPythonInfo && Date.now() - cachedPythonInfo.checkedAt < 60_000) {
      return cachedPythonInfo;
    }
    let available = false;
    let version: string | null = null;
    try {
      const py = spawnSync("python3", ["--version"], { encoding: "utf8", timeout: 1500 });
      if (py.status === 0) {
        available = true;
        version = (py.stdout || py.stderr || "").trim();
      }
    } catch {
      available = false;
    }
    cachedPythonInfo = { checkedAt: Date.now(), available, version };
    return cachedPythonInfo;
  };

  apiRouter.get('/telemetry/metrics', async (_req, res) => {
    try {
      const cpuCores = os.cpus().length || 1;
      const loadAvg = os.loadavg();
      const cpuUsagePercent = Math.min(100, Math.round((loadAvg[0] / cpuCores) * 100 * 10) / 10);

      const totalMemBytes = os.totalmem();
      const freeMemBytes = os.freemem();
      const usedMemBytes = Math.max(0, totalMemBytes - freeMemBytes);
      const memUsagePercent = totalMemBytes > 0 ? Math.round((usedMemBytes / totalMemBytes) * 100 * 10) / 10 : 0;

      const procMem = process.memoryUsage();
      const uptimeSec = Math.floor(process.uptime());

      let diskTotalBytes = 0;
      let diskUsedBytes = 0;
      let diskFreeBytes = 0;
      let diskUsagePercent = 0;
      try {
        const st = (fs as any).statfsSync ? (fs as any).statfsSync("/") : null;
        if (st && st.bsize && st.blocks) {
          diskTotalBytes = Number(st.bsize) * Number(st.blocks);
          diskFreeBytes = Number(st.bsize) * Number(st.bavail ?? st.bfree ?? 0);
          diskUsedBytes = Math.max(0, diskTotalBytes - diskFreeBytes);
          diskUsagePercent = diskTotalBytes > 0 ? Math.round((diskUsedBytes / diskTotalBytes) * 100 * 10) / 10 : 0;
        }
      } catch {
        // statfsSync unavailable
      }

      const dbStart = Date.now();
      const dbProbe = await checkSupabaseReachable();
      const dbLatencyMs = dbProbe.reachable ? Math.max(1, Date.now() - dbStart) : null;

      const pythonInfo = checkPythonRuntime();
      const geminiConfigured = Boolean(process.env.GEMINI_API_KEY || process.env.API_KEY);
      const allJobs = backgroundWorkerQueue.getAllJobs();
      const arrowCatalog = arrowFlightEngine.getCatalog();

      return res.json(successResponse({
        timestamp: new Date().toISOString(),
        version: cachedAppVersion,
        environment: process.env.NODE_ENV || "development",
        nodeVersion: process.version,
        platform: process.platform,
        uptimeSeconds: uptimeSec,
        cpu: {
          cores: cpuCores,
          load1m: Number(loadAvg[0].toFixed(2)),
          load5m: Number(loadAvg[1].toFixed(2)),
          load15m: Number(loadAvg[2].toFixed(2)),
          usagePercent: cpuUsagePercent,
        },
        memory: {
          totalBytes: totalMemBytes,
          usedBytes: usedMemBytes,
          freeBytes: freeMemBytes,
          usagePercent: memUsagePercent,
          processRssBytes: procMem.rss,
          processHeapUsedBytes: procMem.heapUsed,
          processHeapTotalBytes: procMem.heapTotal,
        },
        disk: {
          totalBytes: diskTotalBytes,
          usedBytes: diskUsedBytes,
          freeBytes: diskFreeBytes,
          usagePercent: diskUsagePercent,
        },
        database: {
          configured: dbProbe.configured,
          reachable: dbProbe.reachable,
          host: dbProbe.host,
          latencyMs: dbLatencyMs,
          status: dbProbe.reachable ? "Operational" : dbProbe.configured ? "Unreachable" : "Not Configured",
        },
        services: {
          apiServer: { status: "Operational", uptimeSeconds: uptimeSec },
          aiEngine: {
            status: geminiConfigured ? "Operational" : "API Key Missing",
            configured: geminiConfigured,
          },
          pythonRuntime: {
            status: pythonInfo.available ? "Operational" : "Unavailable",
            version: pythonInfo.version,
          },
          workerQueue: {
            status: "Operational",
            totalJobs: allJobs.length,
            runningJobs: allJobs.filter((j: any) => j.status === "RUNNING").length,
            queuedJobs: allJobs.filter((j: any) => j.status === "QUEUED").length,
          },
          arrowEngine: {
            status: "Operational",
            registeredTables: arrowCatalog.length,
          },
        },
      }));
    } catch (err: any) {
      return res.status(500).json(successResponse(null, { error: err.message }));
    }
  });

  apiRouter.get('/telemetry/microvm/pods', async (_req, res) => {
    try {
      const procMem = process.memoryUsage();
      const uptimeSec = Math.floor(process.uptime());
      const loadAvg = os.loadavg();
      const cpuCores = os.cpus().length || 1;
      const cpuPct = Math.min(100, Math.round((loadAvg[0] / cpuCores) * 100 * 10) / 10);
      const allJobs = backgroundWorkerQueue.getAllJobs();
      const runningJobs = allJobs.filter((j: any) => j.status === "RUNNING").length;
      const completedJobs = allJobs.filter((j: any) => j.status === "COMPLETED").length;
      const arrowCatalog = arrowFlightEngine.getCatalog();
      const pythonInfo = checkPythonRuntime();
      const geminiConfigured = Boolean(process.env.GEMINI_API_KEY || process.env.API_KEY);

      const services = [
        {
          id: "node-api-server",
          name: "Express API Runtime",
          type: "Node.js Process",
          status: "Running",
          cpuPercent: cpuPct,
          memoryMb: Math.round(procMem.rss / (1024 * 1024)),
          heapMb: Math.round(procMem.heapUsed / (1024 * 1024)),
          uptimeSeconds: uptimeSec,
          detail: `${process.version} on ${process.platform} (${cpuCores} vCPU)`,
        },
        {
          id: "background-worker-queue",
          name: "Background Worker Queue",
          type: "Worker Threads",
          status: runningJobs > 0 ? "Processing" : "Idle",
          cpuPercent: runningJobs > 0 ? cpuPct : 0,
          memoryMb: Math.round(procMem.external / (1024 * 1024)),
          uptimeSeconds: uptimeSec,
          detail: `${runningJobs} running · ${completedJobs} completed · ${allJobs.length} total jobs`,
        },
        {
          id: "arrow-flight-engine",
          name: "In-Memory Columnar Engine",
          type: "Query Runtime",
          status: "Running",
          cpuPercent: 0,
          memoryMb: Math.round(procMem.arrayBuffers / (1024 * 1024)),
          uptimeSeconds: uptimeSec,
          detail: `${arrowCatalog.length} registered table${arrowCatalog.length === 1 ? "" : "s"}`,
        },
        {
          id: "python-compute-runtime",
          name: "Python Compute Runtime",
          type: "Subprocess Engine",
          status: pythonInfo.available ? "Ready" : "Unavailable",
          cpuPercent: 0,
          memoryMb: 0,
          uptimeSeconds: uptimeSec,
          detail: pythonInfo.version || "python3 binary not detected",
        },
        {
          id: "gemini-ai-gateway",
          name: "Gemini AI Service",
          type: "External Model API",
          status: geminiConfigured ? "Configured" : "Not Configured",
          cpuPercent: 0,
          memoryMb: 0,
          uptimeSeconds: uptimeSec,
          detail: geminiConfigured ? "Server-side API key present" : "GEMINI_API_KEY not set",
        },
      ];

      return res.json(successResponse({ services, pods: services }));
    } catch (err: any) {
      return res.status(500).json(successResponse(null, { error: err.message }));
    }
  });

  // --- AUTHENTICATED USER SETTINGS, PROFILE & BILLING ENDPOINTS ---
  apiRouter.get('/user/settings', async (req, res) => {
    try {
      const user = (req as any).user;
      const stored = ServerStateStore.getUserSettings(user.id);
      const override = ServerStateStore.getUserOverride(user.id);

      let dbProfile: any = null;
      let dbSettings: any = null;
      try {
        const [pRes, sRes] = await Promise.all([
          supabase.from("profiles").select("*").eq("id", user.id).maybeSingle(),
          supabase.from("settings").select("*").eq("user_id", user.id).maybeSingle(),
        ]);
        dbProfile = pRes.data || null;
        dbSettings = sRes.data || null;
      } catch {
        // fallback to server state store
      }

      const plan =
        override?.plan ||
        stored?.plan ||
        dbProfile?.plan ||
        user?.user_metadata?.plan ||
        "Free";

      return res.json(successResponse({
        theme: stored?.theme || dbSettings?.theme || "dark",
        profile: {
          ...(dbProfile || {}),
          ...(stored?.profile || {}),
          ...(override?.full_name ? { full_name: override.full_name } : {}),
          ...(override?.department ? { department: override.department } : {}),
          ...(override?.designation ? { designation: override.designation } : {}),
          ...(override?.organization ? { company: override.organization } : {}),
          ...(override?.phone ? { phone: override.phone } : {}),
        },
        preferences: {
          ...(dbSettings?.preferences || {}),
          ...(stored?.preferences || {}),
        },
        plan,
        role: override?.role || dbProfile?.role || user?.user_metadata?.role || "Member",
      }));
    } catch (err: any) {
      return res.status(500).json(successResponse(null, { error: err.message }));
    }
  });

  apiRouter.patch('/user/settings', async (req, res) => {
    try {
      const user = (req as any).user;
      const { theme, profile, preferences } = req.body || {};

      const patch: any = {};
      if (theme === "dark" || theme === "light" || theme === "system") {
        patch.theme = theme;
      }
      if (profile && typeof profile === "object") {
        const allowedProfileFields = [
          "full_name", "username", "company", "department", "role",
          "designation", "phone", "location", "website", "portfolio", "bio", "avatar_url"
        ];
        const cleanProfile: Record<string, string> = {};
        for (const key of allowedProfileFields) {
          if (typeof profile[key] === "string") {
            cleanProfile[key] = profile[key].trim().slice(0, key === "bio" ? 1000 : 240);
          }
        }
        patch.profile = cleanProfile;
      }
      if (preferences && typeof preferences === "object") {
        patch.preferences = preferences;
      }

      const saved = ServerStateStore.upsertUserSettings(user.id, patch);

      // Best-effort sync to Supabase tables if reachable
      try {
        if (patch.profile && Object.keys(patch.profile).length > 0) {
          await supabase.from("profiles").upsert({
            id: user.id,
            ...patch.profile,
            updated_at: new Date().toISOString(),
          });
        }
        if (patch.theme || patch.preferences) {
          await supabase.from("settings").upsert(
            {
              user_id: user.id,
              ...(patch.theme ? { theme: patch.theme } : {}),
              preferences: saved.preferences || {},
              updated_at: new Date().toISOString(),
            },
            { onConflict: "user_id" }
          );
        }
      } catch {
        // ServerStateStore already persisted the update
      }

      return res.json(successResponse(saved));
    } catch (err: any) {
      return res.status(500).json(successResponse(null, { error: err.message }));
    }
  });

  apiRouter.post('/user/upgrade-request', async (req, res) => {
    try {
      const user = (req as any).user;
      const requestedPlan = typeof req.body?.requested_plan === "string" ? req.body.requested_plan.trim() : "";
      const allowedPlans = ["Starter", "Pro", "Team", "Enterprise"];
      if (!allowedPlans.includes(requestedPlan)) {
        return res.status(400).json(successResponse(null, { error: "Please select a valid plan (Starter, Pro, Team, or Enterprise)." }));
      }

      const override = ServerStateStore.getUserOverride(user.id);
      const storedSettings = ServerStateStore.getUserSettings(user.id);
      const currentPlan = override?.plan || storedSettings?.plan || user?.user_metadata?.plan || "Free";

      const record = {
        id: `upg-${crypto.randomUUID()}`,
        user_id: user.id,
        user_email: user.email || "unknown@user",
        user_name: storedSettings?.profile?.full_name || user?.user_metadata?.full_name || user.email?.split("@")[0] || "Workspace User",
        current_plan: currentPlan,
        requested_plan: requestedPlan,
        status: "pending" as const,
        date: new Date().toISOString(),
      };

      ServerStateStore.addUpgradeRequest(record);

      // Best-effort sync to Supabase
      try {
        await supabase.from("upgrade_requests").insert({
          id: record.id,
          user_id: record.user_id,
          user_email: record.user_email,
          user_name: record.user_name,
          current_plan: record.current_plan,
          requested_plan: record.requested_plan,
          status: "pending",
          created_at: record.date,
        });
        await supabase.from("audit_logs").insert({
          user_id: user.id,
          action: "PLAN_UPGRADE_REQUESTED",
          resource_type: "BILLING",
          resource_id: record.id,
          payload: { current_plan: currentPlan, requested_plan: requestedPlan },
        });
      } catch {
        // Local store persisted the request
      }

      return res.status(201).json(successResponse(record));
    } catch (err: any) {
      return res.status(500).json(successResponse(null, { error: err.message }));
    }
  });

  apiRouter.get('/user/billing', async (req, res) => {
    try {
      const user = (req as any).user;
      const override = ServerStateStore.getUserOverride(user.id);
      const stored = ServerStateStore.getUserSettings(user.id);
      const localRequests = ServerStateStore.getUpgradeRequestsForUser(user.id, user.email);

      let dbRequests: any[] = [];
      let dbInvoices: any[] = [];
      try {
        const [reqRes, invRes] = await Promise.all([
          supabase.from("upgrade_requests").select("*").eq("user_id", user.id).order("created_at", { ascending: false }),
          supabase.from("invoices").select("*").eq("user_id", user.id).order("created_at", { ascending: false }),
        ]);
        dbRequests = reqRes.data || [];
        dbInvoices = invRes.data || [];
      } catch {
        // Optional tables may not exist
      }

      const byId = new Map<string, any>();
      for (const r of dbRequests) byId.set(r.id, r);
      for (const r of localRequests) byId.set(r.id, r);
      const upgradeRequests = Array.from(byId.values()).sort(
        (a, b) => new Date(b.date || b.created_at || 0).getTime() - new Date(a.date || a.created_at || 0).getTime()
      );

      const tier = resolveUserPlanTier(user);
      const planName = override?.plan || stored?.plan || SERVER_PLAN_LIMITS[tier]?.name || "Free";

      return res.json(successResponse({
        current_plan: planName,
        upgrade_requests: upgradeRequests,
        invoices: dbInvoices,
      }));
    } catch (err: any) {
      return res.status(500).json(successResponse(null, { error: err.message }));
    }
  });

  // Mount Feature Routers
  apiRouter.use('/keys', apiKeysRouter);
  apiRouter.use('/gemini', aiAnalystRouter);
  apiRouter.use('/datasets', datasetsRouter);
  apiRouter.use('/admin', adminUsersRouter);
  apiRouter.use('/forecast', forecastRouter);
  apiRouter.use('/notebook', notebookRouter);
  apiRouter.use('/projects', projectsRouter);
  apiRouter.use('/vulnerability', vulnerabilityRouter);
  apiRouter.use('/services', servicesTopologyRouter);
  apiRouter.use('/pipeline', twoStepPipelineRouter);

  app.use('/api/v1', apiRouter);

  // Vite Development / Production static middleware
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: {
          server: httpServer,
        },
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    // Long-term immutable caching for versioned bundles and assets (1 year)
    app.use('/assets', express.static(path.join(distPath, 'assets'), {
      maxAge: '1y',
      immutable: true,
      etag: true,
      lastModified: true
    }));
    // Standard static serving for root assets (favicon, manifest, robots, sitemap)
    app.use(express.static(distPath, { 
      maxAge: '1h', 
      etag: true,
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('.html')) {
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        }
      }
    }));
    app.get('*', (req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.on('error', (err: any) => {
    if (err.code === 'EADDRINUSE') {
      console.warn(`[Vivexa] Port ${PORT} busy, retrying in 1.5s...`);
      setTimeout(() => {
        try {
          httpServer.close();
        } catch (_) {}
        httpServer.listen(PORT, "0.0.0.0");
      }, 1500);
    } else {
      console.error("[Vivexa Server Error]", err);
    }
  });

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Vivexa Enterprise Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
