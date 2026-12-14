import React, { useState } from "react";
import { Users, Share2, Check, Activity } from "lucide-react";
import { useCollaborationStore } from "@/stores/collaborationStore";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { motion, AnimatePresence } from "motion/react";

interface CollaborativeToolbarProps {
  roomTitle?: string;
  className?: string;
}

export const CollaborativeToolbar: React.FC<CollaborativeToolbarProps> = ({
  roomTitle = "Notebook Session",
  className = "",
}) => {
  const {
    collaborators,
    currentUserId,
    activityFeed,
    isFollowingUserId,
    followCollaborator,
  } = useCollaborationStore();

  const [showActivity, setShowActivity] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const remotePeers = collaborators.filter((c) => c.id !== currentUserId);

  const handleCopyShareLink = () => {
    const url = window.location.href;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedLink(true);
    toast.success("Copied notebook link to clipboard.");
    setTimeout(() => setCopiedLink(false), 2000);
  };

  return (
    <div className={`relative flex items-center gap-1.5 ${className}`}>
      {/* Real peer avatars only when remote collaborators are present */}
      {remotePeers.length > 0 && (
        <div className="flex items-center -space-x-1.5 mr-1">
          {remotePeers.map((c) => {
            const isFollowing = isFollowingUserId === c.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => followCollaborator(isFollowing ? null : c.id)}
                className="relative transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded-full"
                title={`${c.name} (${c.role}) · Click to ${isFollowing ? "stop following" : "follow"}`}
              >
                <div
                  className="w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-semibold text-zinc-50 ring-2 ring-[#111114]"
                  style={{ backgroundColor: c.color }}
                >
                  {c.name.charAt(0).toUpperCase()}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Session Activity Button */}
      <Button
        variant="outline"
        size="sm"
        onClick={() => setShowActivity((prev) => !prev)}
        className="h-8 px-2.5 text-xs bg-[#09090b] border-zinc-800 text-zinc-300 hover:text-zinc-50 hover:bg-zinc-800/70 rounded-lg gap-1.5 whitespace-nowrap shrink-0"
        title="Session activity"
      >
        <Activity className="w-3.5 h-3.5 text-zinc-400" />
        <span className="hidden xl:inline">Activity</span>
      </Button>

      {/* Share Link Button */}
      <Button
        variant="outline"
        size="sm"
        onClick={handleCopyShareLink}
        className="h-8 px-2.5 text-xs bg-[#09090b] border-zinc-800 text-zinc-300 hover:text-zinc-50 hover:bg-zinc-800/70 rounded-lg gap-1.5 whitespace-nowrap shrink-0"
        title={`Copy link to ${roomTitle}`}
      >
        {copiedLink ? (
          <Check className="w-3.5 h-3.5 text-emerald-400" />
        ) : (
          <Share2 className="w-3.5 h-3.5 text-zinc-400" />
        )}
        <span className="hidden xl:inline">{copiedLink ? "Copied" : "Share"}</span>
      </Button>

      {/* Activity Popover */}
      <AnimatePresence>
        {showActivity && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4 }}
            transition={{ duration: 0.15 }}
            className="absolute right-0 top-10 w-80 rounded-xl border border-zinc-800 bg-[#111114] shadow-2xl p-3 z-50 text-xs"
          >
            <div className="flex items-center justify-between pb-2 mb-2 border-b border-zinc-800">
              <span className="font-semibold flex items-center gap-1.5 text-zinc-100">
                <Users className="w-3.5 h-3.5 text-zinc-400" />
                Session Activity
              </span>
              <span className="text-[11px] text-zinc-500 tabular-nums">
                {collaborators.length} active
              </span>
            </div>

            <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1 custom-scrollbar">
              {activityFeed.length === 0 ? (
                <p className="text-zinc-500 text-center py-4">No recent session events</p>
              ) : (
                activityFeed.map((act) => (
                  <div
                    key={act.id}
                    className="flex items-start justify-between gap-2 p-2 rounded-lg bg-[#09090b] border border-zinc-800/70"
                  >
                    <div className="min-w-0">
                      <p className="text-zinc-200 leading-snug">
                        <span className="font-medium">{act.userName}</span>{" "}
                        <span className="text-zinc-400">
                          {act.action === "RUN_CELL" && "ran a cell"}
                          {act.action === "EDIT_CELL" && "edited a cell"}
                          {act.action === "ADD_WIDGET" && "added a visualization"}
                          {act.action === "FILTER_CHANGE" && "updated filters"}
                          {act.action === "JOINED_ROOM" && "opened session"}
                          {act.action === "SYNC_STATE" && "saved notebook"}
                        </span>
                      </p>
                      {act.targetName && (
                        <p className="text-[11px] text-zinc-400 font-mono truncate mt-0.5">
                          {act.targetName}
                        </p>
                      )}
                    </div>
                    <span className="text-[10px] text-zinc-500 shrink-0 tabular-nums">
                      {act.timestamp}
                    </span>
                  </div>
                ))
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
