import express from "express";
import crypto from "crypto";
import { sendEmail } from "../emailService";
import {
  findInvitationAndWorkspace,
  getAdminSupabaseClient,
  getPublicAppBaseUrl,
  getUserSupabaseClient,
  getWorkspaceSeatUsage,
  orgSuccessResponse,
  resolveUserWorkspace
} from "../services/orgWorkspaceHelpers";
import { logger } from "../utils/logger";

export function createOrgInvitationsRouter(): express.Router {
  const router = express.Router();

  // Public validation of invite token
  router.get("/invitations/validate/:id", async (req: express.Request, res: express.Response) => {
    try {
      const { id } = req.params;
      if (!id) {
        return res.status(400).json(orgSuccessResponse(null, { error: "Invitation token is required" }));
      }

      const adminClient = getAdminSupabaseClient();
      const result = await findInvitationAndWorkspace(adminClient, id);

      if (!result || !result.invite) {
        return res
          .status(404)
          .json(orgSuccessResponse(null, { error: "Invitation not found or has been revoked." }));
      }

      const { invite: inviteData, workspace: workspaceData } = result;
      const isExpired = inviteData.expires_at ? new Date(inviteData.expires_at) < new Date() : false;
      const isPending = inviteData.status === "Pending";
      const isAccepted = inviteData.status === "Accepted";
      const isValid = isPending && !isExpired;

      return res.json(
        orgSuccessResponse({
          id: inviteData.id,
          email: inviteData.email,
          role: inviteData.role || "Analyst",
          department: inviteData.department || "Organisational Development & Renewal",
          status: inviteData.status,
          workspace_id: inviteData.workspace_id || workspaceData?.id,
          workspace_name: workspaceData?.name || "Vivexa Analytical Workspace",
          organization_id: workspaceData?.organization_id || workspaceData?.id,
          expires_at: inviteData.expires_at,
          is_valid: isValid,
          is_expired: isExpired,
          is_accepted: isAccepted
        })
      );
    } catch (err: any) {
      logger.error({ err }, "Error validating invitation token");
      return res.status(500).json(orgSuccessResponse(null, { error: err.message }));
    }
  });

  // Invite new member by email
  router.post("/invite", async (req: express.Request, res: express.Response) => {
    try {
      const user = (req as any).user;
      if (!user) {
        return res
          .status(401)
          .json(orgSuccessResponse(null, { error: "Unauthorized: Authentication session required" }));
      }

      const {
        email,
        role = "Analyst",
        workspace_id,
        department = "Organisational Development & Renewal",
        specialization = "",
        notes = ""
      } = req.body;

      if (!email || !email.includes("@")) {
        return res
          .status(400)
          .json(orgSuccessResponse(null, { error: "Please provide a valid recipient email address." }));
      }

      const adminClient = getAdminSupabaseClient();
      const userClient = getUserSupabaseClient(req);

      let workspace: any = null;
      let isAuthorized = false;

      try {
        const resolved = await resolveUserWorkspace(user, workspace_id, userClient);
        workspace = resolved.workspace;
        isAuthorized = resolved.isAuthorized;
      } catch (resolveErr: any) {
        logger.error({ err: resolveErr }, "Failed resolving invitation workspace context");
        return res.status(400).json(
          orgSuccessResponse(null, {
            error:
              "Active workspace context could not be located. A personal workspace has been initialized for your account. Please retry your invitation."
          })
        );
      }

      if (!workspace) {
        return res.status(404).json(
          orgSuccessResponse(null, {
            error: "Workspace context was not found. Please select an active workspace before inviting talent."
          })
        );
      }

      if (!isAuthorized) {
        return res.status(403).json(
          orgSuccessResponse(null, {
            error:
              "Forbidden: Only Workspace Owners, Admins, or Managers have permission to invite talent to this workspace."
          })
        );
      }

      const targetWorkspaceId = workspace.id;
      const workspaceName = workspace.name || "Analytical Workspace";

      const capacityInfo = await getWorkspaceSeatUsage(adminClient, workspace);
      if (!capacityInfo.hasCapacity) {
        const capacityMessage = `Workspace seat capacity reached: ${capacityInfo.totalOccupied}/${capacityInfo.seatCapacity} allocated seats are currently occupied or pending. Please upgrade your workspace tier or manage existing members before inviting new talent.`;
        return res.status(400).json(
          orgSuccessResponse(null, {
            error: capacityMessage,
            code: "WORKSPACE_CAPACITY_REACHED",
            activeCount: capacityInfo.activeCount,
            pendingCount: capacityInfo.pendingCount,
            totalOccupied: capacityInfo.totalOccupied,
            seatCapacity: capacityInfo.seatCapacity
          })
        );
      }

      const cleanEmail = email.trim().toLowerCase();
      const { data: existingUser } = await adminClient
        .from("users")
        .select("id, email")
        .eq("email", cleanEmail)
        .maybeSingle();

      if (existingUser) {
        const { data: isMember } = await adminClient
          .from("workspace_members")
          .select("id, role, status")
          .eq("workspace_id", targetWorkspaceId)
          .eq("user_id", existingUser.id)
          .maybeSingle();

        if (isMember) {
          return res.status(400).json(
            orgSuccessResponse(null, {
              error: `This user (${cleanEmail}) is already an active member of "${workspaceName}" with the ${isMember.role} role.`
            })
          );
        }
      }

      const currentMetadata = { ...(workspace.metadata || {}) };
      if (!Array.isArray(currentMetadata.invitations)) {
        currentMetadata.invitations = [];
      }

      const existingInvite = currentMetadata.invitations.find(
        (inv: any) => inv.email?.toLowerCase() === cleanEmail && inv.status === "Pending"
      );

      if (existingInvite) {
        return res.status(400).json(
          orgSuccessResponse(null, {
            error: `An active invitation is already pending for ${cleanEmail}. You can resend or manage it from the Pending Invitations tab.`
          })
        );
      }

      const newInviteId = crypto.randomUUID();
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      const newInvite = {
        id: newInviteId,
        workspace_id: targetWorkspaceId,
        email: cleanEmail,
        role,
        department: department || "Organisational Development & Renewal",
        specialization: specialization || "",
        notes: notes || "",
        invited_by: user.id,
        status: "Pending",
        created_at: new Date().toISOString(),
        expires_at: expiresAt
      };

      currentMetadata.invitations.push(newInvite);

      const { error: userTableInsertErr } = await userClient.from("workspace_invitations").insert({
        id: newInviteId,
        workspace_id: targetWorkspaceId,
        email: cleanEmail,
        role,
        department: newInvite.department,
        invited_by: user.id,
        status: "Pending",
        expires_at: newInvite.expires_at,
        created_at: newInvite.created_at
      });

      if (userTableInsertErr) {
        await adminClient.from("workspace_invitations").insert({
          id: newInviteId,
          workspace_id: targetWorkspaceId,
          email: cleanEmail,
          role,
          department: newInvite.department,
          invited_by: user.id,
          status: "Pending",
          expires_at: newInvite.expires_at,
          created_at: newInvite.created_at
        });
      }

      const { error: userUpdateErr } = await userClient
        .from("workspaces")
        .update({ metadata: currentMetadata, updated_at: new Date().toISOString() })
        .eq("id", targetWorkspaceId);

      if (userUpdateErr) {
        await adminClient
          .from("workspaces")
          .update({ metadata: currentMetadata, updated_at: new Date().toISOString() })
          .eq("id", targetWorkspaceId);
      }

      const appBaseUrl = getPublicAppBaseUrl(req);
      const inviteUrl = `${appBaseUrl}/invite?invite_id=${newInvite.id}&email=${encodeURIComponent(cleanEmail)}`;

      await sendEmail({
        recipient: cleanEmail,
        template: "invite",
        subject: `Invitation to join ${workspaceName} on Vivexa (${department})`,
        data: {
          workspace_id: targetWorkspaceId,
          inviter_name: user.email?.split("@")[0] || "A collaborator",
          inviter_email: user.email || "partner@vivexa.com",
          role,
          department,
          invite_url: inviteUrl,
          expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toLocaleDateString(),
          workspace_name: workspaceName
        }
      });

      if (existingUser) {
        try {
          await adminClient.from("notifications").insert({
            user_id: existingUser.id,
            type: "invitation",
            title: "Workspace Invitation Received",
            message: `You have been invited to join ${workspaceName} as ${role} in ${department}.`,
            link: "/workspace/organization"
          });
        } catch (err) {
          logger.warn({ err: (err as Error)?.message || String(err) }, "org_invite_notification_failed");
        }
      }

      await adminClient.from("audit_logs").insert({
        user_id: user.id,
        action: "MEMBER_INVITED",
        resource_type: "WORKSPACE",
        resource_id: targetWorkspaceId,
        payload: { invited_email: cleanEmail, role, department, specialization, invitation_id: newInviteId }
      });

      return res.status(201).json(orgSuccessResponse(newInvite));
    } catch (err: any) {
      logger.error({ err }, "Unexpected exception in invite handler");
      return res
        .status(500)
        .json(orgSuccessResponse(null, { error: err.message || "Internal server error while dispatching invitation." }));
    }
  });

  // Resend invitation email
  router.post("/invitations/:id/resend", async (req: express.Request, res: express.Response) => {
    try {
      const user = (req as any).user;
      const { id } = req.params;
      if (!user) return res.status(401).json(orgSuccessResponse(null, { error: "Unauthorized" }));

      const adminClient = getAdminSupabaseClient();
      const result = await findInvitationAndWorkspace(adminClient, id);

      if (!result || !result.invite || !result.workspace) {
        return res.status(404).json(orgSuccessResponse(null, { error: "Invitation not found" }));
      }

      const { invite, workspace: foundWorkspace } = result;
      const isInviter = invite.invited_by === user.id;
      const isOwner = foundWorkspace.owner_id === user.id;
      let isAuthorized = isInviter || isOwner;

      if (!isAuthorized) {
        const { data: reqMember } = await adminClient
          .from("workspace_members")
          .select("role")
          .eq("workspace_id", foundWorkspace.id)
          .eq("user_id", user.id)
          .maybeSingle();
        const roleLower = reqMember?.role?.toLowerCase();
        if (roleLower === "owner" || roleLower === "admin" || roleLower === "manager") {
          isAuthorized = true;
        }
      }

      if (!isAuthorized) {
        return res.status(403).json(
          orgSuccessResponse(null, {
            error: "Forbidden: You do not have permission to resend invitations for this workspace"
          })
        );
      }

      const appBaseUrl = getPublicAppBaseUrl(req);
      const inviteUrl = `${appBaseUrl}/invite?invite_id=${invite.id}&email=${encodeURIComponent(invite.email)}`;

      await sendEmail({
        recipient: invite.email,
        template: "invite",
        subject: `Reminder: Invitation to join ${foundWorkspace.name || "Workspace"} on Vivexa`,
        data: {
          workspace_id: foundWorkspace.id,
          inviter_name: user.email?.split("@")[0] || "A collaborator",
          inviter_email: user.email || "partner@vivexa.com",
          role: invite.role,
          department: invite.department || "Organisational Development & Renewal",
          invite_url: inviteUrl,
          expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toLocaleDateString(),
          workspace_name: foundWorkspace.name || "Workspace"
        }
      });

      await adminClient.from("audit_logs").insert({
        user_id: user.id,
        action: "MEMBER_INVITE_RESENT",
        resource_type: "WORKSPACE",
        resource_id: foundWorkspace.id,
        payload: { invited_email: invite.email, role: invite.role, department: invite.department }
      });

      return res.json(orgSuccessResponse({ success: true, message: `Invitation resent to ${invite.email}` }));
    } catch (err: any) {
      return res.status(500).json(orgSuccessResponse(null, { error: err.message }));
    }
  });

  // Cancel invitation
  router.delete("/invitations/:id", async (req: express.Request, res: express.Response) => {
    try {
      const user = (req as any).user;
      const { id } = req.params;
      if (!user) return res.status(401).json(orgSuccessResponse(null, { error: "Unauthorized" }));

      const userClient = getUserSupabaseClient(req);
      const adminClient = getAdminSupabaseClient();
      const result = await findInvitationAndWorkspace(adminClient, id);

      if (!result || !result.invite || !result.workspace) {
        return res.status(404).json(orgSuccessResponse(null, { error: "Invitation not found" }));
      }

      const { invite, workspace: foundWorkspace } = result;
      let isAuthorized = invite.invited_by === user.id || foundWorkspace.owner_id === user.id;

      if (!isAuthorized) {
        const { data: reqMember } = await adminClient
          .from("workspace_members")
          .select("role")
          .eq("workspace_id", foundWorkspace.id)
          .eq("user_id", user.id)
          .maybeSingle();
        const roleLower = reqMember?.role?.toLowerCase();
        if (roleLower === "owner" || roleLower === "admin") {
          isAuthorized = true;
        }
      }

      if (!isAuthorized) {
        return res.status(403).json(
          orgSuccessResponse(null, {
            error: "Forbidden: Only the inviter or Workspace Owners/Admins can cancel invitations"
          })
        );
      }

      await userClient.from("workspace_invitations").update({ status: "Cancelled" }).eq("id", id);
      await adminClient.from("workspace_invitations").update({ status: "Cancelled" }).eq("id", id);

      try {
        const { data: currentWs } = await adminClient
          .from("workspaces")
          .select("id, metadata")
          .eq("id", foundWorkspace.id)
          .maybeSingle();

        if (currentWs?.metadata && Array.isArray(currentWs.metadata.invitations)) {
          const updatedMeta = {
            ...currentWs.metadata,
            invitations: currentWs.metadata.invitations.map((inv: any) =>
              inv.id === id ? { ...inv, status: "Cancelled" } : inv
            )
          };
          await userClient
            .from("workspaces")
            .update({ metadata: updatedMeta, updated_at: new Date().toISOString() })
            .eq("id", foundWorkspace.id);
        }
      } catch (err) {
        logger.warn({ err: (err as Error)?.message || String(err), inviteId: id }, "org_invite_cancel_meta_update_failed");
      }

      return res.json(orgSuccessResponse({ id, status: "Cancelled" }));
    } catch (err: any) {
      return res.status(500).json(orgSuccessResponse(null, { error: err.message }));
    }
  });

  // Get pending invitations for logged-in user
  router.get("/invitations/incoming", async (req: express.Request, res: express.Response) => {
    try {
      const user = (req as any).user;
      if (!user) return res.status(401).json(orgSuccessResponse(null, { error: "Unauthorized" }));

      const adminClient = getAdminSupabaseClient();
      const { data, error } = await adminClient
        .from("workspace_invitations")
        .select("*, workspaces(name)")
        .eq("email", user.email?.trim().toLowerCase())
        .eq("status", "Pending");

      if (error) {
        return res.status(400).json(orgSuccessResponse(null, { error: error.message }));
      }

      const invitesWithWorkspace = (data || []).map((invite: any) => ({
        ...invite,
        workspace_name: invite.workspaces?.name || "Workspace"
      }));

      return res.json(orgSuccessResponse(invitesWithWorkspace));
    } catch (err: any) {
      return res.status(500).json(orgSuccessResponse(null, { error: err.message }));
    }
  });

  // Accept invitation
  const handleAcceptInvitation = async (req: express.Request, res: express.Response) => {
    try {
      const user = (req as any).user;
      const id = req.params.id || req.body?.id || req.body?.invitationId || req.body?.token;

      if (!user) {
        return res
          .status(401)
          .json(orgSuccessResponse(null, { error: "Unauthorized: Valid session required" }));
      }
      if (!id) {
        return res.status(400).json(orgSuccessResponse(null, { error: "Invitation ID is required" }));
      }

      const adminClient = getAdminSupabaseClient();
      const result = await findInvitationAndWorkspace(adminClient, id);

      if (!result || !result.invite) {
        return res
          .status(404)
          .json(orgSuccessResponse(null, { error: "Invitation not found or has been revoked" }));
      }

      const { invite, workspace } = result;
      const workspaceId = invite.workspace_id || workspace?.id;
      const workspaceName = workspace?.name || "Analytical Workspace";
      const organizationId = workspace?.organization_id || workspaceId;

      const { data: existingMember } = await adminClient
        .from("workspace_members")
        .select("id, workspace_id, role, status")
        .eq("workspace_id", workspaceId)
        .eq("user_id", user.id)
        .maybeSingle();

      if (invite.status === "Accepted" && existingMember && existingMember.status === "active") {
        return res.json(
          orgSuccessResponse({
            id: invite.id,
            workspace_id: workspaceId,
            workspace_name: workspaceName,
            role: existingMember.role || invite.role || "Analyst",
            status: "active",
            message: `You are already an active member of "${workspaceName}".`
          })
        );
      }

      if (invite.status !== "Pending" && invite.status !== "Accepted") {
        return res
          .status(400)
          .json(orgSuccessResponse(null, { error: `Invitation is no longer active (Status: ${invite.status})` }));
      }

      await adminClient
        .from("workspace_invitations")
        .update({ status: "Accepted", accepted_at: new Date().toISOString() })
        .eq("id", id);

      try {
        const { data: targetWs } = await adminClient
          .from("workspaces")
          .select("id, metadata, name, organization_id")
          .eq("id", workspaceId)
          .maybeSingle();

        if (targetWs?.metadata && Array.isArray(targetWs.metadata.invitations)) {
          const targetMeta = {
            ...targetWs.metadata,
            invitations: targetWs.metadata.invitations.map((inv: any) =>
              inv.id === id ? { ...inv, status: "Accepted", accepted_at: new Date().toISOString() } : inv
            )
          };
          await adminClient
            .from("workspaces")
            .update({ metadata: targetMeta, updated_at: new Date().toISOString() })
            .eq("id", targetWs.id);
        }
      } catch (err) {
        logger.warn({ err: (err as Error)?.message || String(err) }, "org_invite_accept_ws_update_failed");
      }

      let memberData = existingMember;
      if (!existingMember) {
        const { data: newMember, error: memberErr } = await adminClient
          .from("workspace_members")
          .insert({
            workspace_id: workspaceId,
            user_id: user.id,
            role: invite.role || "Analyst",
            status: "active"
          })
          .select()
          .single();

        if (memberErr) throw memberErr;
        memberData = newMember;
      } else {
        const { data: updatedMember } = await adminClient
          .from("workspace_members")
          .update({
            status: "active",
            role: invite.role || existingMember.role || "Analyst",
            updated_at: new Date().toISOString()
          })
          .eq("id", existingMember.id)
          .select()
          .single();
        if (updatedMember) memberData = updatedMember;
      }

      try {
        const { data: authUserData } = await adminClient.auth.admin.getUserById(user.id);
        const currentMeta = authUserData?.user?.user_metadata || {};
        await adminClient.auth.admin.updateUserById(user.id, {
          user_metadata: {
            ...currentMeta,
            organization_id: organizationId,
            workspace_id: workspaceId,
            organization_name: workspaceName,
            company: workspaceName,
            role: invite.role || currentMeta.role || "Analyst",
            department: invite.department || currentMeta.department || "Organisational Development & Renewal",
            onboarded_at: new Date().toISOString()
          }
        });
      } catch (err) {
        logger.warn({ err: (err as Error)?.message || String(err) }, "org_invite_accept_auth_meta_failed");
      }

      try {
        await adminClient
          .from("profiles")
          .upsert({ user_id: user.id, company: workspaceName, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
        await adminClient.from("users").update({ updated_at: new Date().toISOString() }).eq("id", user.id);
      } catch (err) {
        logger.warn({ err: (err as Error)?.message || String(err) }, "org_invite_accept_profile_sync_failed");
      }

      await adminClient.from("audit_logs").insert({
        user_id: user.id,
        action: "MEMBER_JOINED",
        resource_type: "WORKSPACE",
        resource_id: workspaceId,
        payload: {
          invitation_id: id,
          role: invite.role,
          department: invite.department,
          organization_id: organizationId
        }
      });

      try {
        const recipientEmail = user.email || invite.email;
        const memberFullName = user.user_metadata?.first_name
          ? `${user.user_metadata.first_name} ${user.user_metadata.last_name || ""}`.trim()
          : user.user_metadata?.full_name || recipientEmail.split("@")[0] || "Enterprise Member";
        const appBaseUrl = getPublicAppBaseUrl(req);

        await sendEmail({
          recipient: recipientEmail,
          template: "invite_accepted_onboarding",
          subject: `Welcome to ${workspaceName} on Vivexa — Getting Started Guide & Workspace Access`,
          data: {
            name: memberFullName,
            email: recipientEmail,
            workspace_id: workspaceId,
            workspace_name: workspaceName,
            organization_id: organizationId,
            role: invite.role || "Analyst",
            department: invite.department || "Analytical Operations",
            workspace_url: `${appBaseUrl}/workspace`,
            datasets_url: `${appBaseUrl}/workspace/datasets`,
            ai_chat_url: `${appBaseUrl}/workspace/ai/chat`,
            reports_url: `${appBaseUrl}/workspace/reports`,
            manual_url: `${appBaseUrl}/workspace/manual`,
            help_url: `${appBaseUrl}/workspace/help`,
            settings_url: `${appBaseUrl}/workspace/settings`,
            onboarded_at: new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })
          }
        });

        if (invite.invited_by) {
          const { data: inviterUser } = await adminClient.auth.admin.getUserById(invite.invited_by);
          const inviterEmail = inviterUser?.user?.email;
          if (inviterEmail && inviterEmail.toLowerCase() !== recipientEmail.toLowerCase()) {
            await sendEmail({
              recipient: inviterEmail,
              template: "member_joined_notification",
              subject: `Team Update: ${memberFullName} has joined ${workspaceName}`,
              data: {
                workspace_name: workspaceName,
                workspace_id: workspaceId,
                member_name: memberFullName,
                member_email: recipientEmail,
                role: invite.role || "Analyst",
                department: invite.department || "Analytical Operations",
                workspace_url: `${appBaseUrl}/workspace/organization`
              }
            });

            await adminClient.from("notifications").insert({
              user_id: invite.invited_by,
              type: "invitation_accepted",
              title: "Invitation Accepted",
              message: `${memberFullName} (${recipientEmail}) has accepted the invitation and joined ${workspaceName} as ${invite.role || "Analyst"}.`,
              link: "/workspace/organization"
            });
          }
        }
      } catch (err) {
        logger.warn({ err: (err as Error)?.message || String(err) }, "org_invite_decline_meta_update_failed");
      }

      return res.json(
        orgSuccessResponse({
          ...memberData,
          workspace_id: workspaceId,
          organization_id: organizationId,
          workspace_name: workspaceName
        })
      );
    } catch (err: any) {
      logger.error({ err }, "Unexpected error during invite acceptance");
      return res
        .status(500)
        .json(orgSuccessResponse(null, { error: err.message || "Internal server error accepting invitation" }));
    }
  };

  router.post("/invitations/:id/accept", handleAcceptInvitation);
  router.post("/invitations/accept", handleAcceptInvitation);

  // Decline invitation
  router.post("/invitations/:id/decline", async (req: express.Request, res: express.Response) => {
    try {
      const user = (req as any).user;
      const { id } = req.params;
      if (!user) return res.status(401).json(orgSuccessResponse(null, { error: "Unauthorized" }));

      const adminClient = getAdminSupabaseClient();
      const { error } = await adminClient
        .from("workspace_invitations")
        .update({ status: "Declined" })
        .eq("id", id)
        .eq("email", user.email?.trim().toLowerCase());

      if (error) {
        return res.status(400).json(orgSuccessResponse(null, { error: error.message }));
      }

      return res.json(orgSuccessResponse({ id, status: "Declined" }));
    } catch (err: any) {
      return res.status(500).json(orgSuccessResponse(null, { error: err.message }));
    }
  });

  return router;
}
