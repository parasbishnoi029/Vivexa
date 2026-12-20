import { supabase } from "@/lib/supabase";
import { clientLogger } from "@/lib/clientLogger";

export async function diagnoseDatabaseSync() {
  clientLogger.info("diagnostic.db_sync_started");
  
  let profilesCount = 0;
  let membersCount = 0;
  let authUsersCount = 0;

  try {
    const { count, error } = await supabase.from('profiles').select('*', { count: 'exact', head: true });
    if (!error && count !== null) {
      profilesCount = count;
    }
  } catch (e: any) {
    clientLogger.warn("diagnostic.profiles_count_failed", { error: e?.message || String(e) });
  }

  try {
    const { count, error } = await supabase.from('workspace_members').select('*', { count: 'exact', head: true });
    if (!error && count !== null) {
      membersCount = count;
    }
  } catch (e: any) {
    clientLogger.warn("diagnostic.members_count_failed", { error: e?.message || String(e) });
  }

  try {
    const { data, error } = await supabase.rpc('get_auth_users_count');
    if (!error && data !== null) {
      authUsersCount = Number(data);
    }
  } catch {
    authUsersCount = profilesCount;
  }

  const results = {
    auth_users_count: authUsersCount,
    profiles_count: profilesCount,
    workspace_members_count: membersCount,
    discrepancy: Math.abs(authUsersCount - profilesCount),
    timestamp: new Date().toISOString()
  };

  clientLogger.info("diagnostic.db_sync_completed", results);
  return results;
}
