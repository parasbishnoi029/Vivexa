import React from "react";
import { 
  LineChart as LineChartIcon, BarChart2, PieChart as PieChartIcon, 
  Maximize2, Edit3, Trash2, ShieldCheck, GitBranch 
} from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { 
  ResponsiveContainer, AreaChart, Area, BarChart, Bar, 
  XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, Legend, 
  ComposedChart, Line, LineChart, PieChart, Pie, Cell, Brush 
} from "recharts";
import { CustomWidgetConfig } from "@/components/workspace/CustomWidgetModal";
import { formatColumnTitle, BI_PALETTE } from "@/lib/biUtils";
import type { AuditPointPayload } from "@/components/workspace/charts/ChartLineageDrawer";

interface BIChartsGridProps {
  primaryDateCol: string | null;
  primaryMeasureCol: string | null;
  primaryDimCol: string;
  secondaryDimCol: string;
  timeSeriesData: any[];
  primaryDimBreakdown: { name: string; value: number }[];
  secondaryDimBreakdown: { name: string; value: number }[];
  customWidgets: CustomWidgetConfig[];
  filteredRows: Record<string, any>[];
  showForecast: boolean;
  onExpandChart: (title: string, chartType: string, data: any[], dimensionKey?: string, measureKey?: string, color?: string) => void;
  onToggleDimensionFilter: (dim: string, val: string) => void;
  onEditWidget: (widget: CustomWidgetConfig) => void;
  onDeleteWidget: (id: string) => void;
  onAuditPoint?: (payload: AuditPointPayload) => void;
}

function BIChartsGridComponent({
  primaryDateCol,
  primaryMeasureCol,
  primaryDimCol,
  secondaryDimCol,
  timeSeriesData,
  primaryDimBreakdown,
  secondaryDimBreakdown,
  customWidgets,
  filteredRows,
  showForecast,
  onExpandChart,
  onToggleDimensionFilter,
  onEditWidget,
  onDeleteWidget,
  onAuditPoint
}: BIChartsGridProps) {
  return (
    <div className="space-y-4">
      {/* 1. Middle Row: Primary Timeline with ML Forecast + Categorical Distributions */}
      <div className="grid grid-cols-12 gap-4">
        
        {/* Primary Time Series with ML Forecast (8 cols) */}
        <Card className="col-span-12 lg:col-span-8 bg-[#111114] border-zinc-800 backdrop-blur-sm shadow-xl flex flex-col">
          <CardHeader className="p-4 pb-2 border-b border-zinc-800/60 bg-[#111114] flex flex-row items-center justify-between">
            <CardTitle className="text-xs font-bold text-zinc-50 uppercase tracking-wider flex items-center gap-2">
              <LineChartIcon className="h-4 w-4 text-zinc-200" />
              Timeline Dynamics & Predictive ML Forecast
            </CardTitle>
            <div className="flex items-center gap-2">
              {onAuditPoint && primaryMeasureCol && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const last = [...timeSeriesData].reverse().find((d) => d.actual !== undefined && d.actual !== null);
                    onAuditPoint({
                      label: last?.name ? `Period ${last.name}` : "Timeline Variance Check",
                      metric: `Why Did ${formatColumnTitle(primaryMeasureCol)} Change?`,
                      value: last?.actual != null ? Number(last.actual) : filteredRows.length,
                      rowCount: filteredRows.length,
                      datasetName: "BI Canvas Dataset",
                      dimensionCol: primaryDimCol,
                      measureCol: primaryMeasureCol,
                      dateCol: primaryDateCol,
                      sqlQuery: `SELECT "${primaryDateCol || primaryDimCol}" AS period, SUM("${primaryMeasureCol}") AS total, COUNT(*) AS n FROM public.bi_dataset GROUP BY 1 ORDER BY 1;`,
                      pythonFormula: `drivers = decompose_variance(df, measure="${primaryMeasureCol}", dimensions=["${primaryDimCol}", "${secondaryDimCol}"])`,
                    });
                  }}
                  className="h-6 text-[10px] bg-[#09090b] border-zinc-800 text-amber-300 hover:border-amber-500/40 px-2 rounded-lg"
                  title="Run root-cause driver breakdown and lineage audit"
                >
                  <GitBranch className="h-3 w-3 mr-1" />
                  Why?
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                onClick={() => onExpandChart(
                  "Timeline Dynamics & Predictive ML Forecast",
                  "area",
                  timeSeriesData,
                  "name",
                  "actual",
                  "#6366f1"
                )}
                className="h-6 text-[10px] bg-[#09090b] border-zinc-800 text-zinc-300 hover:text-zinc-50 px-2 rounded-lg"
                title="Expand Fullscreen"
              >
                <Maximize2 className="h-3 w-3" />
              </Button>
            </div>
          </CardHeader>
          
          <CardContent className="p-4 flex-1">
            <div className="h-[320px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={timeSeriesData} margin={{ top: 10, right: 10, left: 10, bottom: 0 }}>
                  <defs>
                    <linearGradient id="actualGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#6366f1" stopOpacity={0.4}/>
                      <stop offset="95%" stopColor="#6366f1" stopOpacity={0}/>
                    </linearGradient>
                    <linearGradient id="forecastGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.3}/>
                      <stop offset="95%" stopColor="#f59e0b" stopOpacity={0}/>
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                  <XAxis dataKey="name" stroke="#64748b" fontSize={10} tickLine={false} />
                  <YAxis 
                    stroke="#64748b" 
                    fontSize={10} 
                    tickLine={false} 
                    tickFormatter={(v) => v >= 1000000 ? `$${(v/1000000).toFixed(1)}M` : v >= 1000 ? `$${(v/1000).toFixed(0)}k` : `$${v}`} 
                  />
                  <RechartsTooltip 
                    contentStyle={{ backgroundColor: '#020617', borderColor: '#334155', borderRadius: '8px', fontSize: '11px' }}
                    formatter={(val: any, name: string) => [
                      val ? `$${Number(val).toLocaleString()}` : "N/A", 
                      name === "actual" ? "Historical Actual" : name === "forecast" ? "ML Predicted" : name
                    ]}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '8px' }} />
                  <Area 
                    type="monotone" 
                    dataKey="actual" 
                    name="Historical Actual"
                    stroke="#6366f1" 
                    strokeWidth={2.5} 
                    fillOpacity={1} 
                    fill="url(#actualGrad)"
                    activeDot={
                      onAuditPoint && primaryMeasureCol
                        ? {
                            r: 6,
                            fill: "#f59e0b",
                            stroke: "#09090b",
                            strokeWidth: 2,
                            cursor: "pointer",
                            onClick: (_e: unknown, payload: any) => {
                              const d = payload?.payload;
                              if (!d) return;
                              onAuditPoint({
                                label: `Period ${d.name || "Spike"}`,
                                metric: `Why Did ${formatColumnTitle(primaryMeasureCol)} Change?`,
                                value: d.actual != null ? Number(d.actual) : 0,
                                rowCount: filteredRows.length,
                                datasetName: "BI Canvas Dataset",
                                dimensionCol: primaryDimCol,
                                measureCol: primaryMeasureCol,
                                dateCol: primaryDateCol,
                                sqlQuery: `SELECT "${primaryDimCol}", SUM("${primaryMeasureCol}") AS contribution FROM public.bi_dataset WHERE "${primaryDateCol || primaryDimCol}" = '${String(d.name || "").replace(/'/g, "''")}' GROUP BY 1 ORDER BY 2 DESC;`,
                                pythonFormula: `drivers = decompose_variance(df, measure="${primaryMeasureCol}", dimensions=["${primaryDimCol}", "${secondaryDimCol}"])`,
                              });
                            },
                          }
                        : undefined
                    }
                  />
                  {showForecast && (
                    <Area 
                      type="monotone" 
                      dataKey="forecast" 
                      name="ML Forecast Envelope"
                      stroke="#f59e0b" 
                      strokeWidth={2} 
                      strokeDasharray="4 4"
                      fillOpacity={1} 
                      fill="url(#forecastGrad)" 
                    />
                  )}
                  <Brush dataKey="name" height={20} stroke="#475569" fill="#0f172a" />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>

        {/* Categorical Breakdowns (4 cols) */}
        <div className="col-span-12 lg:col-span-4 flex flex-col gap-4">
          
          {/* Breakdown 1: Primary Dimension Bar Chart */}
          <Card className="bg-[#111114] border-zinc-800 backdrop-blur-sm shadow-xl flex-1 flex flex-col">
            <CardHeader className="p-3 pb-1 border-b border-zinc-800/60 bg-[#111114] flex items-center justify-between">
              <CardTitle className="text-xs font-bold text-zinc-50 uppercase tracking-wider flex items-center gap-2">
                <BarChart2 className="h-3.5 w-3.5 text-emerald-400" />
                {formatColumnTitle(primaryDimCol)}
              </CardTitle>
              <div className="flex items-center gap-1.5">
                {onAuditPoint && primaryMeasureCol && (
                  <button
                    onClick={() => onAuditPoint({
                      label: `${formatColumnTitle(primaryDimCol)} Breakdown`,
                      metric: `SUM(${primaryMeasureCol})`,
                      value: primaryDimBreakdown[0]?.value ?? 0,
                      rowCount: filteredRows.length,
                      datasetName: "BI Canvas Dataset",
                      dimensionCol: primaryDimCol,
                      measureCol: primaryMeasureCol,
                      dateCol: primaryDateCol,
                      sqlQuery: `SELECT "${primaryDimCol}", SUM("${primaryMeasureCol}") AS volume FROM public.bi_dataset GROUP BY 1 ORDER BY 2 DESC;`,
                      pythonFormula: `df.groupby("${primaryDimCol}")["${primaryMeasureCol}"].sum().sort_values(ascending=False)`,
                    })}
                    className="p-1 text-emerald-400/80 hover:text-emerald-300"
                    title="Audit Lineage"
                  >
                    <ShieldCheck className="h-3 w-3" />
                  </button>
                )}
                <button
                  onClick={() => onExpandChart(
                    `${formatColumnTitle(primaryDimCol)} Slices`,
                    "bar",
                    primaryDimBreakdown,
                    "name",
                    "value",
                    "#10b981"
                  )}
                  className="p-1 text-zinc-400 hover:text-zinc-50"
                  title="Expand"
                >
                  <Maximize2 className="h-3 w-3" />
                </button>
              </div>
            </CardHeader>
            <CardContent className="p-3 flex-1">
              <div className="h-[180px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={primaryDimBreakdown} layout="vertical" margin={{ top: 0, right: 20, left: 10, bottom: 0 }}>
                    <XAxis type="number" hide />
                    <YAxis dataKey="name" type="category" stroke="#94a3b8" fontSize={10} tickLine={false} axisLine={false} width={85} />
                    <RechartsTooltip 
                      contentStyle={{ backgroundColor: '#020617', borderColor: '#334155', borderRadius: '6px', fontSize: '11px' }}
                      formatter={(val: number) => [`$${(val/1000).toFixed(1)}k`, 'Volume']}
                    />
                    <Bar 
                      dataKey="value" 
                      fill="#10b981" 
                      radius={[0, 4, 4, 0]} 
                      barSize={14}
                      onClick={(data) => {
                        if (primaryDimCol && data.name) {
                          onToggleDimensionFilter(primaryDimCol, data.name);
                        }
                      }}
                      className="cursor-pointer hover:opacity-80 transition-opacity"
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

          {/* Breakdown 2: Donut / Segment Composition */}
          <Card className="bg-[#111114] border-zinc-800 backdrop-blur-sm shadow-xl flex-1 flex flex-col">
            <CardHeader className="p-3 pb-1 border-b border-zinc-800/60 bg-[#111114] flex items-center justify-between">
              <CardTitle className="text-xs font-bold text-zinc-50 uppercase tracking-wider flex items-center gap-2">
                <PieChartIcon className="h-3.5 w-3.5 text-blue-400" />
                {formatColumnTitle(secondaryDimCol)}
              </CardTitle>
              <div className="flex items-center gap-1.5">
                {onAuditPoint && primaryMeasureCol && (
                  <button
                    onClick={() => onAuditPoint({
                      label: `${formatColumnTitle(secondaryDimCol)} Share`,
                      metric: `SUM(${primaryMeasureCol})`,
                      value: secondaryDimBreakdown[0]?.value ?? 0,
                      rowCount: filteredRows.length,
                      datasetName: "BI Canvas Dataset",
                      dimensionCol: secondaryDimCol,
                      measureCol: primaryMeasureCol,
                      dateCol: primaryDateCol,
                      sqlQuery: `SELECT "${secondaryDimCol}", SUM("${primaryMeasureCol}") AS volume FROM public.bi_dataset GROUP BY 1 ORDER BY 2 DESC;`,
                      pythonFormula: `df.groupby("${secondaryDimCol}")["${primaryMeasureCol}"].sum()`,
                    })}
                    className="p-1 text-emerald-400/80 hover:text-emerald-300"
                    title="Audit Lineage"
                  >
                    <ShieldCheck className="h-3 w-3" />
                  </button>
                )}
                <button
                  onClick={() => onExpandChart(
                    `${formatColumnTitle(secondaryDimCol)} Composition`,
                    "pie",
                    secondaryDimBreakdown,
                    "name",
                    "value"
                  )}
                  className="p-1 text-zinc-400 hover:text-zinc-50"
                  title="Expand"
                >
                  <Maximize2 className="h-3 w-3" />
                </button>
              </div>
            </CardHeader>
            <CardContent className="p-3 flex-1">
              <div className="h-[180px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={secondaryDimBreakdown}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={30}
                      outerRadius={55}
                      paddingAngle={3}
                      onClick={(data) => {
                        if (secondaryDimCol && data.name) {
                          onToggleDimensionFilter(secondaryDimCol, data.name);
                        }
                      }}
                      className="cursor-pointer"
                    >
                      {secondaryDimBreakdown.map((_, index) => (
                        <Cell key={`cell-${index}`} fill={BI_PALETTE[index % BI_PALETTE.length]} />
                      ))}
                    </Pie>
                    <RechartsTooltip 
                      contentStyle={{ backgroundColor: '#020617', borderColor: '#334155', borderRadius: '6px', fontSize: '11px' }}
                      formatter={(val: number) => [`$${(val/1000).toFixed(1)}k`, 'Volume']}
                    />
                    <Legend wrapperStyle={{ fontSize: '10px' }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

        </div>
      </div>

      {/* 2. User-Created Custom Widgets Grid */}
      {customWidgets.length > 0 && (
        <div className="grid grid-cols-12 gap-4">
          {customWidgets.map((widget) => {
            // Compute aggregated data for this custom widget
            const groupMap = new Map<string, { sum: number; count: number; min: number; max: number; values: number[] }>();
            
            filteredRows.forEach(r => {
              const dim = String(r[widget.dimension] || "Unknown");
              const meas = Number(r[widget.measure]) || 0;
              if (!groupMap.has(dim)) {
                groupMap.set(dim, { sum: 0, count: 0, min: Infinity, max: -Infinity, values: [] });
              }
              const g = groupMap.get(dim)!;
              g.sum += meas;
              g.count += 1;
              if (meas < g.min) g.min = meas;
              if (meas > g.max) g.max = meas;
              g.values.push(meas);
            });

            const wData = Array.from(groupMap.entries())
              .map(([name, g]) => {
                let val = g.sum;
                if (widget.aggregation === "AVG") val = g.count > 0 ? g.sum / g.count : 0;
                else if (widget.aggregation === "COUNT") val = g.count;
                else if (widget.aggregation === "MIN") val = g.min === Infinity ? 0 : g.min;
                else if (widget.aggregation === "MAX") val = g.max === -Infinity ? 0 : g.max;
                else if (widget.aggregation === "MEDIAN") {
                  g.values.sort((a, b) => a - b);
                  val = g.values.length > 0 ? g.values[Math.floor(g.values.length / 2)] : 0;
                }
                return { name, val: Number(val.toFixed(2)) };
              })
              .slice(0, 10);

            const colSpanClass = 
              widget.span === 3 ? "lg:col-span-3" :
              widget.span === 4 ? "lg:col-span-4" :
              widget.span === 8 ? "lg:col-span-8" :
              widget.span === 12 ? "lg:col-span-12" : "lg:col-span-6";

            return (
              <Card 
                key={widget.id} 
                className={`col-span-12 ${colSpanClass} bg-[#111114] border-zinc-800 backdrop-blur-sm shadow-xl flex flex-col relative group`}
              >
                <CardHeader className="p-3 pb-1 border-b border-zinc-800/60 bg-[#111114] flex flex-row items-center justify-between">
                  <CardTitle className="text-xs font-bold text-zinc-50 uppercase tracking-wider flex items-center gap-2">
                    <span>{widget.title}</span>
                    <span className="text-[9px] bg-zinc-900 text-zinc-200 px-1.5 py-0.5 rounded font-mono">
                      {widget.aggregation}
                    </span>
                  </CardTitle>
                  
                  <div className="flex items-center gap-1">
                    {onAuditPoint && (
                      <button
                        onClick={() => onAuditPoint({
                          label: widget.title,
                          metric: `${widget.aggregation}(${widget.measure})`,
                          value: wData[0]?.val ?? 0,
                          rowCount: filteredRows.length,
                          datasetName: "BI Canvas Dataset",
                          dimensionCol: widget.dimension,
                          measureCol: widget.measure,
                          dateCol: primaryDateCol,
                          sqlQuery: `SELECT "${widget.dimension}", ${widget.aggregation}("${widget.measure}") AS val FROM public.bi_dataset GROUP BY 1 LIMIT 10;`,
                          pythonFormula: `df.groupby("${widget.dimension}")["${widget.measure}"].agg("${widget.aggregation.toLowerCase()}")`,
                        })}
                        className="text-emerald-400/80 hover:text-emerald-300 p-1"
                        title="Audit Widget Lineage"
                      >
                        <ShieldCheck className="h-3 w-3" />
                      </button>
                    )}
                    <button 
                      onClick={() => onExpandChart(
                        widget.title,
                        widget.type,
                        wData,
                        "name",
                        "val",
                        widget.color
                      )}
                      className="text-zinc-400 hover:text-zinc-50 p-1"
                      title="Expand"
                    >
                      <Maximize2 className="h-3 w-3" />
                    </button>
                    <button 
                      onClick={() => onEditWidget(widget)}
                      className="opacity-0 group-hover:opacity-100 text-zinc-400 hover:text-zinc-200 transition-opacity p-1"
                      title="Edit Widget"
                    >
                      <Edit3 className="h-3 w-3" />
                    </button>
                    <button 
                      onClick={() => onDeleteWidget(widget.id)}
                      className="opacity-0 group-hover:opacity-100 text-zinc-500 hover:text-rose-400 transition-opacity p-1"
                      title="Delete Widget"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </CardHeader>
                
                <CardContent className="p-3 flex-1 flex flex-col justify-center">
                  <div className="h-[200px] w-full flex items-center justify-center">
                    {widget.type === "metric" ? (
                      <div className="flex flex-col items-center justify-center p-6 text-center">
                        <span className="text-xs text-zinc-400 uppercase font-mono font-bold mb-1">
                          {widget.aggregation} of {formatColumnTitle(widget.measure)}
                        </span>
                        <div className="text-4xl font-black text-zinc-50 tracking-tight" style={{ color: widget.color }}>
                          ${wData.reduce((acc, curr) => acc + curr.val, 0).toLocaleString()}
                        </div>
                        <span className="text-[10px] text-zinc-500 font-mono mt-2">
                          Computed across {filteredRows.length.toLocaleString()} active records
                        </span>
                      </div>
                    ) : widget.type === "pie" ? (
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={wData}
                            dataKey="val"
                            nameKey="name"
                            cx="50%"
                            cy="50%"
                            innerRadius={35}
                            outerRadius={65}
                            paddingAngle={3}
                            onClick={(d) => onToggleDimensionFilter(widget.dimension, d.name)}
                            className="cursor-pointer"
                          >
                            {wData.map((_, i) => (
                              <Cell key={`cell-${i}`} fill={BI_PALETTE[i % BI_PALETTE.length]} />
                            ))}
                          </Pie>
                          <RechartsTooltip contentStyle={{ backgroundColor: '#020617', borderColor: '#334155', fontSize: '11px' }} />
                          <Legend wrapperStyle={{ fontSize: '10px' }} />
                        </PieChart>
                      </ResponsiveContainer>
                    ) : widget.type === "line" ? (
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={wData}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                          <XAxis dataKey="name" stroke="#64748b" fontSize={10} />
                          <YAxis stroke="#64748b" fontSize={10} />
                          <RechartsTooltip contentStyle={{ backgroundColor: '#020617', borderColor: '#334155' }} />
                          <Line type="monotone" dataKey="val" stroke={widget.color} strokeWidth={2.5} />
                        </LineChart>
                      </ResponsiveContainer>
                    ) : widget.type === "area" ? (
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={wData}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                          <XAxis dataKey="name" stroke="#64748b" fontSize={10} />
                          <YAxis stroke="#64748b" fontSize={10} />
                          <RechartsTooltip contentStyle={{ backgroundColor: '#020617', borderColor: '#334155' }} />
                          <Area type="monotone" dataKey="val" stroke={widget.color} fill={widget.color} fillOpacity={0.3} />
                        </AreaChart>
                      </ResponsiveContainer>
                    ) : widget.type === "column" ? (
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={wData}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                          <XAxis dataKey="name" stroke="#64748b" fontSize={10} />
                          <YAxis stroke="#64748b" fontSize={10} />
                          <RechartsTooltip contentStyle={{ backgroundColor: '#020617', borderColor: '#334155' }} />
                          <Bar 
                            dataKey="val" 
                            fill={widget.color} 
                            radius={[4, 4, 0, 0]} 
                            onClick={(d) => onToggleDimensionFilter(widget.dimension, d.name)}
                            className="cursor-pointer hover:opacity-80"
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    ) : (
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={wData} layout="vertical">
                          <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" horizontal={false} />
                          <XAxis type="number" stroke="#64748b" fontSize={10} />
                          <YAxis dataKey="name" type="category" stroke="#64748b" fontSize={10} width={80} />
                          <RechartsTooltip contentStyle={{ backgroundColor: '#020617', borderColor: '#334155' }} />
                          <Bar 
                            dataKey="val" 
                            fill={widget.color} 
                            radius={[0, 4, 4, 0]} 
                            onClick={(d) => onToggleDimensionFilter(widget.dimension, d.name)}
                            className="cursor-pointer hover:opacity-80"
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

export const BIChartsGrid = React.memo(BIChartsGridComponent);
