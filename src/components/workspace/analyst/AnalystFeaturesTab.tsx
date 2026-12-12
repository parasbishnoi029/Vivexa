import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { BarChart3, Filter, TrendingUp } from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts";

interface AnalystFeaturesTabProps {
  computedProfile: any;
  selectedFeatureCol: string;
  onSelectFeatureCol: (col: string) => void;
  activeFeatureObj: any;
}

export function AnalystFeaturesTab({
  computedProfile,
  selectedFeatureCol,
  onSelectFeatureCol,
  activeFeatureObj,
}: AnalystFeaturesTabProps) {
  const activeCol = selectedFeatureCol || computedProfile.numericColumns?.[0];
  const distBins = computedProfile.chartData?.distributions?.find((d: any) => d.columnName === activeCol)?.bins;

  return (
    <div className="space-y-6">
      <Card className="bg-[#111114] border-zinc-800/50 backdrop-blur-xl">
        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <CardTitle className="text-base text-zinc-50 flex items-center gap-2">
              <BarChart3 className="h-5 w-5 text-zinc-200" /> Interactive Feature Inspector
            </CardTitle>
            <CardDescription className="text-xs text-zinc-400">
              Explore real distribution histograms and descriptive stats for any numeric column.
            </CardDescription>
          </div>

          {computedProfile.numericColumns?.length > 0 && (
            <div className="flex items-center gap-2">
              <Filter className="h-4 w-4 text-zinc-400" />
              <select
                value={activeCol}
                onChange={(e) => onSelectFeatureCol(e.target.value)}
                className="bg-[#09090b] border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-zinc-200 font-mono focus:outline-none focus:border-zinc-700"
              >
                {computedProfile.numericColumns.map((col: string) => (
                  <option key={col} value={col}>
                    {col}
                  </option>
                ))}
              </select>
            </div>
          )}
        </CardHeader>

        <CardContent className="space-y-6">
          {activeFeatureObj && activeFeatureObj.numericStats && (
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
              {[
                { label: "Min", val: activeFeatureObj.numericStats.min.toLocaleString() },
                { label: "Max", val: activeFeatureObj.numericStats.max.toLocaleString() },
                { label: "Mean", val: activeFeatureObj.numericStats.mean.toLocaleString() },
                { label: "Median", val: activeFeatureObj.numericStats.median.toLocaleString() },
                { label: "Std Dev", val: activeFeatureObj.numericStats.std.toLocaleString() },
                { label: "Skewness", val: activeFeatureObj.numericStats.skewness.toFixed(4) },
                { label: "IQR", val: activeFeatureObj.numericStats.iqr.toLocaleString() },
                {
                  label: "Outliers",
                  val: `${activeFeatureObj.numericStats.outlierCount} (${activeFeatureObj.numericStats.outlierPercentage}%)`,
                },
              ].map((st, i) => (
                <div key={i} className="p-2.5 rounded-xl bg-[#09090b]/60 border border-zinc-800 text-center space-y-1">
                  <span className="text-[10px] font-bold uppercase text-zinc-500">{st.label}</span>
                  <p className="text-xs font-mono font-bold text-zinc-50 truncate">{st.val}</p>
                </div>
              ))}
            </div>
          )}

          {distBins ? (
            <div className="h-64 pt-2">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={distBins}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                  <XAxis dataKey="label" stroke="#94a3b8" fontSize={10} />
                  <YAxis stroke="#94a3b8" fontSize={10} />
                  <Tooltip contentStyle={{ backgroundColor: "#0f172a", borderColor: "#334155", borderRadius: "8px" }} />
                  <Bar dataKey="count" fill="#6366f1" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="text-xs text-zinc-500 text-center py-6">
              Select a numerical feature above to inspect distribution histogram.
            </p>
          )}
        </CardContent>
      </Card>

      {computedProfile.correlations && computedProfile.correlations.length > 0 && (
        <Card className="bg-[#111114] border-zinc-800/50 backdrop-blur-xl">
          <CardHeader>
            <CardTitle className="text-base text-zinc-50 flex items-center gap-2">
              <TrendingUp className="h-5 w-5 text-zinc-200" /> Pearson Correlation Matrix Pairs
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#09090b]/80 text-zinc-400 uppercase font-semibold border-b border-zinc-800">
                  <tr>
                    <th className="p-3">Feature 1</th>
                    <th className="p-3">Feature 2</th>
                    <th className="p-3">Pearson r</th>
                    <th className="p-3">Spearman ρ</th>
                    <th className="p-3">Strength</th>
                    <th className="p-3">Exact Student-t Significance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/60">
                  {computedProfile.correlations.slice(0, 12).map((corr: any, i: number) => {
                    const pVal = typeof corr.pValue === "number" ? corr.pValue : 1;
                    const qVal = typeof corr.fdrAdjustedQValue === "number" ? corr.fdrAdjustedQValue : pVal;
                    const isSig = typeof corr.significantFdr05 === "boolean" ? corr.significantFdr05 : pVal < 0.05;
                    const pLabel = pVal < 0.0001 ? "p < 0.0001" : `p = ${pVal.toFixed(4)}`;
                    return (
                      <tr key={i} className="hover:bg-zinc-800/30 font-mono">
                        <td className="p-3 font-bold text-zinc-200">{corr.col1}</td>
                        <td className="p-3 font-bold text-zinc-200">{corr.col2}</td>
                        <td className="p-3 font-bold text-zinc-200">
                          {corr.correlation > 0 ? `+${corr.correlation.toFixed(3)}` : corr.correlation.toFixed(3)}
                        </td>
                        <td className="p-3 text-zinc-300">
                          {typeof corr.spearmanCorrelation === "number"
                            ? corr.spearmanCorrelation > 0
                              ? `+${corr.spearmanCorrelation.toFixed(3)}`
                              : corr.spearmanCorrelation.toFixed(3)
                            : "—"}
                        </td>
                        <td className="p-3 text-zinc-300 font-sans">{corr.strength}</td>
                        <td className="p-3">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase font-sans ${
                              isSig
                                ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                                : "bg-zinc-800 text-zinc-400"
                            }`}
                            title={`Benjamini-Hochberg FDR q = ${qVal.toFixed(4)}${corr.sampleSize ? `, n = ${corr.sampleSize}` : ""}`}
                          >
                            {isSig ? `Sig (${pLabel})` : `NS (${pLabel})`}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
