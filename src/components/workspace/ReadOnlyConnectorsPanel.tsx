import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import {
  Database,
  FileSpreadsheet,
  Cloud,
  Play,
  ShieldCheck,
  ArrowRight,
  Trash2,
  Loader2,
  CheckCircle2,
  Lock,
  RefreshCw,
  KeyRound,
  CalendarClock,
  FolderOpen,
  Server,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { useAuthStore } from "@/stores/authStore";
import { ObjectStorageParquetBrowser } from "./ObjectStorageParquetBrowser";

type ScheduleCadence = "manual" | "daily" | "weekly";
type ConnectorTabId =
  | "postgres"
  | "google_sheets"
  | "snowflake"
  | "bigquery"
  | "databricks"
  | "redshift"
  | "mysql"
  | "mssql"
  | "object_storage";

interface SavedConnector {
  id: string;
  name: string;
  connector_type: Exclude<ConnectorTabId, "object_storage">;
  config: Record<string, any>;
  hasEncryptedCredentials?: boolean;
  schedule_cadence?: ScheduleCadence;
  last_synced_at?: string;
  last_row_count?: number;
}

interface ConnectorImportResult {
  connectorType: string;
  tableName: string;
  columns: string[];
  rows: Record<string, any>[];
  rowCount: number;
  executionMs: number;
  lineageSql: string;
}

interface ReadOnlyConnectorsPanelProps {
  onImportRows?: (result: ConnectorImportResult) => void;
}

export function ReadOnlyConnectorsPanel({ onImportRows }: ReadOnlyConnectorsPanelProps) {
  const navigate = useNavigate();
  const token = useAuthStore((s) => s.session?.access_token);

  const [connectorTab, setConnectorTab] = useState<ConnectorTabId>("postgres");
  const [savedConnectors, setSavedConnectors] = useState<SavedConnector[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<ConnectorImportResult | null>(null);

  const [pgName, setPgName] = useState("Production Read Replica");
  const [pgConnStr, setPgConnStr] = useState("");
  const [pgSql, setPgSql] = useState("SELECT * FROM information_schema.tables LIMIT 50");
  const [pgSave, setPgSave] = useState(true);
  const [pgEncrypt, setPgEncrypt] = useState(true);
  const [pgSslRejectUnauthorized, setPgSslRejectUnauthorized] = useState(true);
  const [pgSslCaCert, setPgSslCaCert] = useState("");

  const [gsName, setGsName] = useState("Quarterly Revenue Sheet");
  const [gsUrl, setGsUrl] = useState("");
  const [gsToken, setGsToken] = useState("");
  const [gsSave, setGsSave] = useState(true);
  const [gsEncrypt, setGsEncrypt] = useState(true);

  const [sfName, setSfName] = useState("Snowflake Finance Mart");
  const [sfAccount, setSfAccount] = useState("");
  const [sfWarehouse, setSfWarehouse] = useState("COMPUTE_WH");
  const [sfDatabase, setSfDatabase] = useState("");
  const [sfSchema, setSfSchema] = useState("PUBLIC");
  const [sfToken, setSfToken] = useState("");
  const [sfSql, setSfSql] = useState("SELECT * FROM REVENUE_SUMMARY LIMIT 500");
  const [sfSave, setSfSave] = useState(true);
  const [sfEncrypt, setSfEncrypt] = useState(true);

  const [bqName, setBqName] = useState("BigQuery Analytics");
  const [bqProject, setBqProject] = useState("");
  const [bqLocation, setBqLocation] = useState("US");
  const [bqToken, setBqToken] = useState("");
  const [bqSql, setBqSql] = useState("SELECT * FROM `my_dataset.sales_daily` LIMIT 500");
  const [bqSave, setBqSave] = useState(true);
  const [bqEncrypt, setBqEncrypt] = useState(true);

  // Databricks SQL Warehouse
  const [dbxName, setDbxName] = useState("Databricks Lakehouse");
  const [dbxHost, setDbxHost] = useState("");
  const [dbxWarehouseId, setDbxWarehouseId] = useState("");
  const [dbxCatalog, setDbxCatalog] = useState("main");
  const [dbxSchema, setDbxSchema] = useState("default");
  const [dbxToken, setDbxToken] = useState("");
  const [dbxSql, setDbxSql] = useState("SELECT * FROM finance_metrics LIMIT 500");
  const [dbxSave, setDbxSave] = useState(true);
  const [dbxEncrypt, setDbxEncrypt] = useState(true);

  // Amazon Redshift
  const [rsName, setRsName] = useState("Amazon Redshift Warehouse");
  const [rsHost, setRsHost] = useState("");
  const [rsPort, setRsPort] = useState("5439");
  const [rsDatabase, setRsDatabase] = useState("dev");
  const [rsUser, setRsUser] = useState("");
  const [rsPassword, setRsPassword] = useState("");
  const [rsSql, setRsSql] = useState("SELECT * FROM public.revenue_summary LIMIT 500");
  const [rsSave, setRsSave] = useState(true);
  const [rsEncrypt, setRsEncrypt] = useState(true);

  // MySQL / Aurora
  const [myName, setMyName] = useState("MySQL Read Replica");
  const [myHost, setMyHost] = useState("");
  const [myPort, setMyPort] = useState("3306");
  const [myDatabase, setMyDatabase] = useState("");
  const [myUser, setMyUser] = useState("");
  const [myPassword, setMyPassword] = useState("");
  const [mySql, setMySql] = useState("SELECT * FROM transactions LIMIT 500");
  const [mySave, setMySave] = useState(true);
  const [myEncrypt, setMyEncrypt] = useState(true);

  // Microsoft SQL Server / Azure SQL
  const [msName, setMsName] = useState("SQL Server Read Replica");
  const [msServer, setMsServer] = useState("");
  const [msPort, setMsPort] = useState("1433");
  const [msDatabase, setMsDatabase] = useState("");
  const [msUser, setMsUser] = useState("");
  const [msPassword, setMsPassword] = useState("");
  const [msSql, setMsSql] = useState("SELECT TOP 500 * FROM dbo.FinancialLedger");
  const [msSave, setMsSave] = useState(true);
  const [msEncrypt, setMsEncrypt] = useState(true);

  const authHeaders = (): Record<string, string> => {
    const h: Record<string, string> = { "Content-Type": "application/json" };
    if (token) h["Authorization"] = `Bearer ${token}`;
    return h;
  };

  const fetchSavedConnectors = async () => {
    try {
      const resp = await fetch("/api/v1/connectors", { headers: authHeaders() });
      const json = await resp.json();
      if (resp.ok && json.success) {
        setSavedConnectors(json.data?.connectors || []);
      }
    } catch {
      // ignore initial load error
    }
  };

  useEffect(() => {
    fetchSavedConnectors();
  }, [token]);

  const handleDeleteSaved = async (id: string) => {
    try {
      const resp = await fetch(`/api/v1/connectors/${id}`, {
        method: "DELETE",
        headers: authHeaders(),
      });
      if (resp.ok) {
        setSavedConnectors((prev) => prev.filter((c) => c.id !== id));
        toast.success("Saved connector removed.");
      }
    } catch {
      toast.error("Failed to remove connector.");
    }
  };

  const handleSyncSaved = async (conn: SavedConnector) => {
    setSyncingId(conn.id);
    try {
      const resp = await fetch(`/api/v1/connectors/${conn.id}/sync`, {
        method: "POST",
        headers: authHeaders(),
      });
      const json = await resp.json();
      if (!resp.ok || !json.success) {
        throw new Error(json.error || "Connector sync failed.");
      }
      const result: ConnectorImportResult = json.data;
      setLastResult(result);
      onImportRows?.(result);
      fetchSavedConnectors();
      toast.success(
        `Re-synced ${result.rowCount.toLocaleString()} rows into '${result.tableName}' (${result.executionMs}ms).`
      );
    } catch (err: any) {
      toast.error(err?.message || "Failed to re-sync connector.");
    } finally {
      setSyncingId(null);
    }
  };

  const handleScheduleChange = async (id: string, scheduleCadence: ScheduleCadence) => {
    try {
      const resp = await fetch(`/api/v1/connectors/${id}/schedule`, {
        method: "PATCH",
        headers: authHeaders(),
        body: JSON.stringify({ scheduleCadence }),
      });
      const json = await resp.json();
      if (!resp.ok || !json.success) {
        throw new Error(json.error || "Failed to update schedule.");
      }
      setSavedConnectors((prev) =>
        prev.map((c) => (c.id === id ? { ...c, schedule_cadence: scheduleCadence } : c))
      );
      toast.success(
        scheduleCadence === "manual"
          ? "Connector set to manual refresh."
          : `Recurring ${scheduleCadence} briefing refresh scheduled.`
      );
    } catch (err: any) {
      toast.error(err?.message || "Could not update schedule.");
    }
  };

  const handleRunConnector = async () => {
    setIsLoading(true);
    try {
      let endpoint = "";
      let body: Record<string, any> = {};

      if (connectorTab === "postgres") {
        endpoint = "/api/v1/connectors/postgres/query";
        body = {
          name: pgName,
          connectionString: pgConnStr,
          sql: pgSql,
          ssl: true,
          sslRejectUnauthorized: pgSslRejectUnauthorized,
          sslCaCert: pgSslCaCert.trim() || undefined,
          saveConnector: pgSave,
          saveEncryptedCredentials: pgSave && pgEncrypt,
        };
      } else if (connectorTab === "google_sheets") {
        endpoint = "/api/v1/connectors/google-sheets/fetch";
        body = {
          name: gsName,
          sheetUrl: gsUrl,
          oauthAccessToken: gsToken || undefined,
          saveConnector: gsSave,
          saveEncryptedCredentials: gsSave && gsEncrypt,
        };
      } else if (connectorTab === "snowflake") {
        endpoint = "/api/v1/connectors/warehouse/query";
        body = {
          provider: "snowflake",
          name: sfName,
          accountIdentifier: sfAccount,
          warehouse: sfWarehouse,
          database: sfDatabase,
          schema: sfSchema,
          bearerToken: sfToken,
          sql: sfSql,
          saveConnector: sfSave,
          saveEncryptedCredentials: sfSave && sfEncrypt,
        };
      } else if (connectorTab === "bigquery") {
        endpoint = "/api/v1/connectors/warehouse/query";
        body = {
          provider: "bigquery",
          name: bqName,
          projectId: bqProject,
          location: bqLocation,
          bearerToken: bqToken,
          sql: bqSql,
          saveConnector: bqSave,
          saveEncryptedCredentials: bqSave && bqEncrypt,
        };
      } else if (connectorTab === "databricks") {
        endpoint = "/api/v1/connectors/databricks/query";
        body = {
          name: dbxName,
          host: dbxHost,
          warehouseId: dbxWarehouseId,
          catalog: dbxCatalog,
          schema: dbxSchema,
          accessToken: dbxToken,
          sql: dbxSql,
          saveConnector: dbxSave,
          saveEncryptedCredentials: dbxSave && dbxEncrypt,
        };
      } else if (connectorTab === "redshift") {
        endpoint = "/api/v1/connectors/redshift/query";
        body = {
          name: rsName,
          host: rsHost,
          port: Number(rsPort) || 5439,
          database: rsDatabase,
          username: rsUser,
          password: rsPassword,
          ssl: true,
          sql: rsSql,
          saveConnector: rsSave,
          saveEncryptedCredentials: rsSave && rsEncrypt,
        };
      } else if (connectorTab === "mysql") {
        endpoint = "/api/v1/connectors/mysql/query";
        body = {
          name: myName,
          host: myHost,
          port: Number(myPort) || 3306,
          database: myDatabase,
          username: myUser,
          password: myPassword,
          ssl: true,
          sql: mySql,
          saveConnector: mySave,
          saveEncryptedCredentials: mySave && myEncrypt,
        };
      } else if (connectorTab === "mssql") {
        endpoint = "/api/v1/connectors/mssql/query";
        body = {
          name: msName,
          server: msServer,
          port: Number(msPort) || 1433,
          database: msDatabase,
          username: msUser,
          password: msPassword,
          encrypt: true,
          sql: msSql,
          saveConnector: msSave,
          saveEncryptedCredentials: msSave && msEncrypt,
        };
      } else {
        setIsLoading(false);
        return;
      }

      const resp = await fetch(endpoint, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify(body),
      });
      const json = await resp.json();

      if (!resp.ok || !json.success) {
        throw new Error(json.error || "Connector query failed.");
      }

      const result: ConnectorImportResult = json.data;
      setLastResult(result);
      onImportRows?.(result);
      fetchSavedConnectors();
      toast.success(
        `Ingested ${result.rowCount.toLocaleString()} rows into DuckDB/Arrow table '${result.tableName}' (${result.executionMs}ms).`
      );
    } catch (err: any) {
      toast.error(err?.message || "Failed to connect to data source.");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card className="bg-[#111114] border-zinc-800/80 shadow-xl">
        <CardHeader className="border-b border-zinc-800/70 pb-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-3">
                <CardTitle className="text-lg font-bold text-zinc-50">
                  Read-Only Live Data Connectors
                </CardTitle>
                <span className="inline-flex items-center gap-1.5 text-xs font-mono text-emerald-400">
                  <Lock className="h-3.5 w-3.5" /> SELECT-Only &middot; AES-256-GCM Vault
                </span>
              </div>
              <CardDescription className="text-zinc-400 mt-1 text-xs">
                Query production warehouses directly with read-only transaction enforcement, automatic DuckDB/Arrow registration, and optional encrypted credential storage for 1-click re-sync.
              </CardDescription>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 pt-3">
            {[
              { id: "postgres" as const, label: "PostgreSQL", icon: Database },
              { id: "snowflake" as const, label: "Snowflake", icon: Cloud },
              { id: "bigquery" as const, label: "BigQuery", icon: Cloud },
              { id: "databricks" as const, label: "Databricks SQL", icon: Cloud },
              { id: "redshift" as const, label: "Redshift", icon: Server },
              { id: "mysql" as const, label: "MySQL", icon: Database },
              { id: "mssql" as const, label: "SQL Server", icon: Server },
              { id: "google_sheets" as const, label: "Google Sheets", icon: FileSpreadsheet },
              { id: "object_storage" as const, label: "S3 / GCS Parquet", icon: FolderOpen },
            ].map((item) => {
              const Icon = item.icon;
              const active = connectorTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setConnectorTab(item.id)}
                  className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-all border cursor-pointer ${
                    active
                      ? "bg-zinc-100 text-zinc-950 border-zinc-200 shadow-sm"
                      : "bg-[#09090b] text-zinc-400 border-zinc-800 hover:text-zinc-100 hover:border-zinc-700"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </button>
              );
            })}
          </div>
        </CardHeader>

        <CardContent className="p-6 space-y-5">
          {connectorTab === "postgres" && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Connection Label</label>
                <input
                  type="text"
                  value={pgName}
                  onChange={(e) => setPgName(e.target.value)}
                  className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 focus:border-zinc-600 outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">PostgreSQL Connection URI (Read Replica)</label>
                <input
                  type="password"
                  placeholder="postgresql://readonly_user:pass@db.example.com:5432/analytics?sslmode=require"
                  value={pgConnStr}
                  onChange={(e) => setPgConnStr(e.target.value)}
                  className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 font-mono focus:border-zinc-600 outline-none"
                />
              </div>
              <div className="md:col-span-2 space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Read-Only SQL Query (SELECT / WITH only, max 100,000 rows staged to Parquet lake)</label>
                <textarea
                  rows={3}
                  value={pgSql}
                  onChange={(e) => setPgSql(e.target.value)}
                  className="w-full rounded-lg bg-[#09090b] border border-zinc-800 p-3 text-xs text-zinc-100 font-mono focus:border-zinc-600 outline-none"
                />
              </div>
              <div className="md:col-span-2 flex flex-wrap gap-5">
                <label className="flex items-center gap-2 text-xs text-zinc-400 cursor-pointer">
                  <input type="checkbox" checked={pgSave} onChange={(e) => setPgSave(e.target.checked)} />
                  Save connector to workspace catalog
                </label>
                {pgSave && (
                  <label className="flex items-center gap-2 text-xs text-emerald-400/90 cursor-pointer">
                    <input type="checkbox" checked={pgEncrypt} onChange={(e) => setPgEncrypt(e.target.checked)} />
                    <KeyRound className="h-3.5 w-3.5" />
                    Encrypt &amp; store credentials (AES-256-GCM) for 1-click re-sync
                  </label>
                )}
                <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pgSslRejectUnauthorized}
                    onChange={(e) => setPgSslRejectUnauthorized(e.target.checked)}
                  />
                  Verify TLS CA certificate (recommended)
                </label>
              </div>
              {pgSslRejectUnauthorized && (
                <div className="md:col-span-2 space-y-1.5">
                  <label className="text-xs font-medium text-zinc-400">
                    Optional Custom Root CA Certificate (PEM — for RDS / Cloud SQL / private CAs)
                  </label>
                  <textarea
                    rows={2}
                    placeholder="-----BEGIN CERTIFICATE-----&#10;...&#10;-----END CERTIFICATE-----"
                    value={pgSslCaCert}
                    onChange={(e) => setPgSslCaCert(e.target.value)}
                    className="w-full rounded-lg bg-[#09090b] border border-zinc-800 p-2.5 text-[11px] text-zinc-200 font-mono focus:border-zinc-600 outline-none"
                  />
                </div>
              )}
            </div>
          )}

          {connectorTab === "google_sheets" && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Dataset Name</label>
                <input
                  type="text"
                  value={gsName}
                  onChange={(e) => setGsName(e.target.value)}
                  className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 focus:border-zinc-600 outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Google Sheets URL</label>
                <input
                  type="url"
                  placeholder="https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=0"
                  value={gsUrl}
                  onChange={(e) => setGsUrl(e.target.value)}
                  className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 font-mono focus:border-zinc-600 outline-none"
                />
              </div>
              <div className="md:col-span-2 space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Optional Google OAuth Bearer Token (for private sheets)</label>
                <input
                  type="password"
                  placeholder="Leave empty for public / link-viewable spreadsheets"
                  value={gsToken}
                  onChange={(e) => setGsToken(e.target.value)}
                  className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 font-mono focus:border-zinc-600 outline-none"
                />
              </div>
              <div className="md:col-span-2 flex flex-wrap gap-5">
                <label className="flex items-center gap-2 text-xs text-zinc-400 cursor-pointer">
                  <input type="checkbox" checked={gsSave} onChange={(e) => setGsSave(e.target.checked)} />
                  Save spreadsheet reference in workspace catalog
                </label>
                {gsSave && gsToken.trim().length > 0 && (
                  <label className="flex items-center gap-2 text-xs text-emerald-400/90 cursor-pointer">
                    <input type="checkbox" checked={gsEncrypt} onChange={(e) => setGsEncrypt(e.target.checked)} />
                    <KeyRound className="h-3.5 w-3.5" />
                    Encrypt OAuth token (AES-256-GCM) for 1-click re-sync
                  </label>
                )}
              </div>
            </div>
          )}

          {connectorTab === "snowflake" && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Connection Name</label>
                <input
                  type="text"
                  value={sfName}
                  onChange={(e) => setSfName(e.target.value)}
                  className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Account Identifier</label>
                <input
                  type="text"
                  placeholder="xy12345.us-east-1"
                  value={sfAccount}
                  onChange={(e) => setSfAccount(e.target.value)}
                  className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 font-mono outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Warehouse</label>
                <input
                  type="text"
                  value={sfWarehouse}
                  onChange={(e) => setSfWarehouse(e.target.value)}
                  className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 font-mono outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Database</label>
                <input
                  type="text"
                  placeholder="FINANCE_DB"
                  value={sfDatabase}
                  onChange={(e) => setSfDatabase(e.target.value)}
                  className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 font-mono outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Schema</label>
                <input
                  type="text"
                  value={sfSchema}
                  onChange={(e) => setSfSchema(e.target.value)}
                  className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 font-mono outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Key-Pair JWT / OAuth Token</label>
                <input
                  type="password"
                  placeholder="eyJhbGciOiJSUzI1NiIs..."
                  value={sfToken}
                  onChange={(e) => setSfToken(e.target.value)}
                  className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 font-mono outline-none"
                />
              </div>
              <div className="md:col-span-3 space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Read-Only SQL Query</label>
                <textarea
                  rows={3}
                  value={sfSql}
                  onChange={(e) => setSfSql(e.target.value)}
                  className="w-full rounded-lg bg-[#09090b] border border-zinc-800 p-3 text-xs text-zinc-100 font-mono outline-none"
                />
              </div>
              <div className="md:col-span-3 flex flex-wrap gap-5">
                <label className="flex items-center gap-2 text-xs text-zinc-400 cursor-pointer">
                  <input type="checkbox" checked={sfSave} onChange={(e) => setSfSave(e.target.checked)} />
                  Save warehouse metadata to catalog
                </label>
                {sfSave && (
                  <label className="flex items-center gap-2 text-xs text-emerald-400/90 cursor-pointer">
                    <input type="checkbox" checked={sfEncrypt} onChange={(e) => setSfEncrypt(e.target.checked)} />
                    <KeyRound className="h-3.5 w-3.5" />
                    Encrypt token &amp; SQL (AES-256-GCM) for 1-click re-sync
                  </label>
                )}
              </div>
            </div>
          )}

          {connectorTab === "bigquery" && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Connection Name</label>
                <input
                  type="text"
                  value={bqName}
                  onChange={(e) => setBqName(e.target.value)}
                  className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">GCP Project ID</label>
                <input
                  type="text"
                  placeholder="my-analytics-prod"
                  value={bqProject}
                  onChange={(e) => setBqProject(e.target.value)}
                  className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 font-mono outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Region / Location</label>
                <input
                  type="text"
                  value={bqLocation}
                  onChange={(e) => setBqLocation(e.target.value)}
                  className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 font-mono outline-none"
                />
              </div>
              <div className="md:col-span-3 space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Google Cloud OAuth Access Token (bigquery.readonly)</label>
                <input
                  type="password"
                  placeholder="ya29.a0..."
                  value={bqToken}
                  onChange={(e) => setBqToken(e.target.value)}
                  className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 font-mono outline-none"
                />
              </div>
              <div className="md:col-span-3 space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Read-Only Standard SQL Query</label>
                <textarea
                  rows={3}
                  value={bqSql}
                  onChange={(e) => setBqSql(e.target.value)}
                  className="w-full rounded-lg bg-[#09090b] border border-zinc-800 p-3 text-xs text-zinc-100 font-mono outline-none"
                />
              </div>
              <div className="md:col-span-3 flex flex-wrap gap-5">
                <label className="flex items-center gap-2 text-xs text-zinc-400 cursor-pointer">
                  <input type="checkbox" checked={bqSave} onChange={(e) => setBqSave(e.target.checked)} />
                  Save BigQuery project metadata to catalog
                </label>
                {bqSave && (
                  <label className="flex items-center gap-2 text-xs text-emerald-400/90 cursor-pointer">
                    <input type="checkbox" checked={bqEncrypt} onChange={(e) => setBqEncrypt(e.target.checked)} />
                    <KeyRound className="h-3.5 w-3.5" />
                    Encrypt OAuth token &amp; SQL (AES-256-GCM) for 1-click re-sync
                  </label>
                )}
              </div>
            </div>
          )}

          {connectorTab === "databricks" && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Connection Label</label>
                <input type="text" value={dbxName} onChange={(e) => setDbxName(e.target.value)} className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 outline-none" />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Workspace Hostname</label>
                <input type="text" placeholder="adb-123456.azuredatabricks.net" value={dbxHost} onChange={(e) => setDbxHost(e.target.value)} className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 font-mono outline-none" />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">SQL Warehouse ID</label>
                <input type="text" placeholder="a1b2c3d4e5f67890" value={dbxWarehouseId} onChange={(e) => setDbxWarehouseId(e.target.value)} className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 font-mono outline-none" />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Unity Catalog</label>
                <input type="text" value={dbxCatalog} onChange={(e) => setDbxCatalog(e.target.value)} className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 font-mono outline-none" />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Schema</label>
                <input type="text" value={dbxSchema} onChange={(e) => setDbxSchema(e.target.value)} className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 font-mono outline-none" />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Personal Access / OAuth Token</label>
                <input type="password" placeholder="dapi..." value={dbxToken} onChange={(e) => setDbxToken(e.target.value)} className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 font-mono outline-none" />
              </div>
              <div className="md:col-span-3 space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Read-Only Databricks SQL Query</label>
                <textarea rows={3} value={dbxSql} onChange={(e) => setDbxSql(e.target.value)} className="w-full rounded-lg bg-[#09090b] border border-zinc-800 p-3 text-xs text-zinc-100 font-mono outline-none" />
              </div>
              <div className="md:col-span-3 flex flex-wrap gap-5">
                <label className="flex items-center gap-2 text-xs text-zinc-400 cursor-pointer">
                  <input type="checkbox" checked={dbxSave} onChange={(e) => setDbxSave(e.target.checked)} />
                  Save Databricks connector to catalog
                </label>
                {dbxSave && (
                  <label className="flex items-center gap-2 text-xs text-emerald-400/90 cursor-pointer">
                    <input type="checkbox" checked={dbxEncrypt} onChange={(e) => setDbxEncrypt(e.target.checked)} />
                    <KeyRound className="h-3.5 w-3.5" />
                    Encrypt token &amp; SQL (AES-256-GCM) for 1-click re-sync
                  </label>
                )}
              </div>
            </div>
          )}

          {connectorTab === "redshift" && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Connection Label</label>
                <input type="text" value={rsName} onChange={(e) => setRsName(e.target.value)} className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 outline-none" />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Redshift Endpoint Host</label>
                <input type="text" placeholder="analytics.xxxx.us-east-1.redshift.amazonaws.com" value={rsHost} onChange={(e) => setRsHost(e.target.value)} className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 font-mono outline-none" />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Port</label>
                <input type="number" value={rsPort} onChange={(e) => setRsPort(e.target.value)} className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 font-mono outline-none" />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Database</label>
                <input type="text" value={rsDatabase} onChange={(e) => setRsDatabase(e.target.value)} className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 font-mono outline-none" />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Read-Only Username</label>
                <input type="text" value={rsUser} onChange={(e) => setRsUser(e.target.value)} className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 font-mono outline-none" />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Password</label>
                <input type="password" value={rsPassword} onChange={(e) => setRsPassword(e.target.value)} className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 font-mono outline-none" />
              </div>
              <div className="md:col-span-3 space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Read-Only Redshift SQL Query</label>
                <textarea rows={3} value={rsSql} onChange={(e) => setRsSql(e.target.value)} className="w-full rounded-lg bg-[#09090b] border border-zinc-800 p-3 text-xs text-zinc-100 font-mono outline-none" />
              </div>
              <div className="md:col-span-3 flex flex-wrap gap-5">
                <label className="flex items-center gap-2 text-xs text-zinc-400 cursor-pointer">
                  <input type="checkbox" checked={rsSave} onChange={(e) => setRsSave(e.target.checked)} />
                  Save Redshift connector to catalog
                </label>
                {rsSave && (
                  <label className="flex items-center gap-2 text-xs text-emerald-400/90 cursor-pointer">
                    <input type="checkbox" checked={rsEncrypt} onChange={(e) => setRsEncrypt(e.target.checked)} />
                    <KeyRound className="h-3.5 w-3.5" />
                    Encrypt credentials (AES-256-GCM) for 1-click re-sync
                  </label>
                )}
              </div>
            </div>
          )}

          {connectorTab === "mysql" && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Connection Label</label>
                <input type="text" value={myName} onChange={(e) => setMyName(e.target.value)} className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 outline-none" />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">MySQL / Aurora Host</label>
                <input type="text" placeholder="mysql-ro.example.com" value={myHost} onChange={(e) => setMyHost(e.target.value)} className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 font-mono outline-none" />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Port</label>
                <input type="number" value={myPort} onChange={(e) => setMyPort(e.target.value)} className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 font-mono outline-none" />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Database</label>
                <input type="text" value={myDatabase} onChange={(e) => setMyDatabase(e.target.value)} className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 font-mono outline-none" />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Read-Only Username</label>
                <input type="text" value={myUser} onChange={(e) => setMyUser(e.target.value)} className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 font-mono outline-none" />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Password</label>
                <input type="password" value={myPassword} onChange={(e) => setMyPassword(e.target.value)} className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 font-mono outline-none" />
              </div>
              <div className="md:col-span-3 space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Read-Only MySQL Query</label>
                <textarea rows={3} value={mySql} onChange={(e) => setMySql(e.target.value)} className="w-full rounded-lg bg-[#09090b] border border-zinc-800 p-3 text-xs text-zinc-100 font-mono outline-none" />
              </div>
              <div className="md:col-span-3 flex flex-wrap gap-5">
                <label className="flex items-center gap-2 text-xs text-zinc-400 cursor-pointer">
                  <input type="checkbox" checked={mySave} onChange={(e) => setMySave(e.target.checked)} />
                  Save MySQL connector to catalog
                </label>
                {mySave && (
                  <label className="flex items-center gap-2 text-xs text-emerald-400/90 cursor-pointer">
                    <input type="checkbox" checked={myEncrypt} onChange={(e) => setMyEncrypt(e.target.checked)} />
                    <KeyRound className="h-3.5 w-3.5" />
                    Encrypt credentials (AES-256-GCM) for 1-click re-sync
                  </label>
                )}
              </div>
            </div>
          )}

          {connectorTab === "mssql" && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Connection Label</label>
                <input type="text" value={msName} onChange={(e) => setMsName(e.target.value)} className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 outline-none" />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">SQL Server / Azure SQL Host</label>
                <input type="text" placeholder="erp-prod.database.windows.net" value={msServer} onChange={(e) => setMsServer(e.target.value)} className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 font-mono outline-none" />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Port</label>
                <input type="number" value={msPort} onChange={(e) => setMsPort(e.target.value)} className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 font-mono outline-none" />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Database</label>
                <input type="text" value={msDatabase} onChange={(e) => setMsDatabase(e.target.value)} className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 font-mono outline-none" />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Read-Only Username</label>
                <input type="text" value={msUser} onChange={(e) => setMsUser(e.target.value)} className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 font-mono outline-none" />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Password</label>
                <input type="password" value={msPassword} onChange={(e) => setMsPassword(e.target.value)} className="w-full h-10 rounded-lg bg-[#09090b] border border-zinc-800 px-3 text-xs text-zinc-100 font-mono outline-none" />
              </div>
              <div className="md:col-span-3 space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Read-Only T-SQL Query (ApplicationIntent=ReadOnly)</label>
                <textarea rows={3} value={msSql} onChange={(e) => setMsSql(e.target.value)} className="w-full rounded-lg bg-[#09090b] border border-zinc-800 p-3 text-xs text-zinc-100 font-mono outline-none" />
              </div>
              <div className="md:col-span-3 flex flex-wrap gap-5">
                <label className="flex items-center gap-2 text-xs text-zinc-400 cursor-pointer">
                  <input type="checkbox" checked={msSave} onChange={(e) => setMsSave(e.target.checked)} />
                  Save SQL Server connector to catalog
                </label>
                {msSave && (
                  <label className="flex items-center gap-2 text-xs text-emerald-400/90 cursor-pointer">
                    <input type="checkbox" checked={msEncrypt} onChange={(e) => setMsEncrypt(e.target.checked)} />
                    <KeyRound className="h-3.5 w-3.5" />
                    Encrypt credentials (AES-256-GCM) for 1-click re-sync
                  </label>
                )}
              </div>
            </div>
          )}

          {connectorTab === "object_storage" && (
            <ObjectStorageParquetBrowser authHeaders={authHeaders} />
          )}

          {connectorTab !== "object_storage" && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-zinc-800/70">
              <div className="flex items-center gap-2 text-xs text-zinc-400">
                <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
                <span>Transactions run read-only with timeout guard, SSRF defense &amp; tenant-isolated DuckDB/Parquet staging.</span>
              </div>
              <Button
                onClick={handleRunConnector}
                disabled={isLoading}
                className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 rounded-xl h-10 px-5 text-xs font-bold gap-2 cursor-pointer"
              >
                {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                {isLoading ? "Querying Source..." : "Run Read-Only Import"}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {lastResult && (
        <Card className="bg-[#111114] border-emerald-500/30">
          <CardContent className="p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0" />
                <div>
                  <p className="text-sm font-bold text-zinc-100 tabular-nums">
                    Imported {lastResult.rowCount.toLocaleString()} rows into <span className="font-mono text-emerald-400">{lastResult.tableName}</span>
                  </p>
                  <p className="text-xs text-zinc-400 tabular-nums">
                    {lastResult.columns.length} columns &middot; {lastResult.executionMs}ms &middot; Registered for verified analysis &amp; SQL lineage
                  </p>
                </div>
              </div>
              <Button
                onClick={() => navigate("/workspace/ai-analyst")}
                className="bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold gap-1.5 cursor-pointer"
              >
                Step 2: Run Verified Audit
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </div>

            {lastResult.rows.length > 0 && (
              <div className="overflow-x-auto rounded-lg border border-zinc-800">
                <table className="w-full text-left text-xs">
                  <thead className="bg-zinc-900/80 text-zinc-300 border-b border-zinc-800">
                    <tr>
                      {lastResult.columns.slice(0, 8).map((col) => (
                        <th key={col} className="px-3 py-2 font-mono font-semibold whitespace-nowrap">
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/60 text-zinc-300">
                    {lastResult.rows.slice(0, 5).map((row, idx) => (
                      <tr key={idx} className="hover:bg-zinc-900/40">
                        {lastResult.columns.slice(0, 8).map((col) => (
                          <td key={col} className="px-3 py-2 whitespace-nowrap max-w-[200px] truncate">
                            {row[col] === null || row[col] === undefined ? "—" : String(row[col])}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {savedConnectors.length > 0 && (
        <Card className="bg-[#111114] border-zinc-800/80">
          <CardHeader className="pb-3 border-b border-zinc-800/70">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="text-sm font-bold text-zinc-200">
                Saved Workspace Connector Catalog ({savedConnectors.length})
              </CardTitle>
              <span className="text-[11px] font-mono text-zinc-500">
                AES-256-GCM Encrypted Vault &middot; Recurring Schedules
              </span>
            </div>
          </CardHeader>
          <CardContent className="pt-4 space-y-2.5">
            {savedConnectors.map((conn) => {
              const canOneClickSync =
                Boolean(conn.hasEncryptedCredentials) || conn.connector_type === "google_sheets";
              const isSyncing = syncingId === conn.id;
              return (
                <div
                  key={conn.id}
                  className="flex flex-col md:flex-row md:items-center justify-between gap-3 p-3.5 rounded-xl bg-[#09090b] border border-zinc-800/80"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-xs font-semibold text-zinc-100 truncate">{conn.name}</p>
                    <p className="text-[11px] text-zinc-400 font-mono tabular-nums truncate">
                      {conn.connector_type.toUpperCase()} &middot; {(conn.last_row_count ?? 0).toLocaleString()} rows &middot; table: {conn.config?.lastTableName || "n/a"}
                      {conn.hasEncryptedCredentials ? " · AES-256-GCM Vault" : " · Metadata Only"}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <div className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#111114] px-2.5 h-8">
                      <CalendarClock className="h-3.5 w-3.5 text-zinc-500" />
                      <select
                        aria-label={`Refresh schedule for ${conn.name}`}
                        value={conn.schedule_cadence || "manual"}
                        onChange={(e) => handleScheduleChange(conn.id, e.target.value as ScheduleCadence)}
                        className="bg-transparent text-[11px] font-medium text-zinc-300 outline-none cursor-pointer"
                      >
                        <option value="manual" className="bg-zinc-950">Manual</option>
                        <option value="daily" className="bg-zinc-950">Daily (08:00 UTC)</option>
                        <option value="weekly" className="bg-zinc-950">Weekly (Mon)</option>
                      </select>
                    </div>

                    <Button
                      variant="outline"
                      size="sm"
                      disabled={isSyncing || !canOneClickSync}
                      onClick={() => handleSyncSaved(conn)}
                      title={
                        canOneClickSync
                          ? "Re-run read-only query and refresh table"
                          : "Re-save with AES-256-GCM Vault enabled to unlock 1-click re-sync"
                      }
                      className="h-8 px-3 rounded-lg border-zinc-800 bg-[#111114] hover:bg-zinc-800 text-zinc-200 text-[11px] font-medium gap-1.5 cursor-pointer"
                    >
                      {isSyncing ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="h-3.5 w-3.5" />
                      )}
                      {isSyncing ? "Syncing..." : "Re-Sync"}
                    </Button>

                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => handleDeleteSaved(conn.id)}
                      className="h-8 w-8 text-zinc-500 hover:text-red-400 cursor-pointer"
                      title="Remove saved connector"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
