import React, { useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { HospitalUnit } from '../../types/qr';
import type { UnitBreakdownChartRow } from '../../utils/documentLogic';

export interface UnitBreakdownChartCardProps {
  data: UnitBreakdownChartRow[];
  onSelectUnit: (unit: HospitalUnit) => void;
}

const CHART_MARGIN = { top: 6, right: 38, left: 4, bottom: 6 } as const;
const X_AXIS_TICK = { fontSize: 11, fill: '#64748b' } as const;
const AXIS_LINE_STYLE = { stroke: 'rgba(148,163,184,0.35)', strokeWidth: 1 } as const;
const TOOLTIP_CURSOR = { fill: 'rgba(0, 101, 164, 0.06)', radius: 8 } as const;
const BAR_RADIUS_PROSES: [number, number, number, number] = [0, 6, 6, 0];
const TABULAR_NUMS_STYLE: React.CSSProperties = { fontVariantNumeric: 'tabular-nums' };
const CURSOR_POINTER_STYLE: React.CSSProperties = { cursor: 'pointer' };
const X_AXIS_DOMAIN: [number, (dataMax: number) => number] = [
  0,
  (dataMax: number) => Math.max(dataMax + 1, 2),
];

export function areUnitBreakdownRowsEqual(
  prev: readonly UnitBreakdownChartRow[],
  next: readonly UnitBreakdownChartRow[]
): boolean {
  if (prev === next) return true;
  if (prev.length !== next.length) return false;
  for (let i = 0; i < prev.length; i++) {
    const a = prev[i];
    const b = next[i];
    if (
      a.unit !== b.unit ||
      a.Aktif !== b.Aktif ||
      a.Perhatian !== b.Perhatian ||
      a.Proses !== b.Proses ||
      a.total !== b.total
    ) {
      return false;
    }
  }
  return true;
}

interface TooltipContentProps {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: UnitBreakdownChartRow }>;
}

const UnitBreakdownTooltipContent: React.FC<TooltipContentProps> = React.memo(
  ({ active, payload }) => {
    if (!active || !payload || payload.length === 0) return null;
    const row = payload[0]?.payload;
    if (!row) return null;
    return (
      <div className="rounded-[18px] border border-white/95 bg-white/96 backdrop-blur-xl px-3.5 py-2.5 shadow-[0_14px_32px_rgba(0,101,164,0.16)] text-xs space-y-1.5 min-w-[210px]">
        <p className="font-bold text-slate-900">
          {row.unit}: {row.total} dokumen
        </p>
        <p className="text-[11px] text-slate-500">
          (Aktif {row.Aktif}, Perhatian {row.Perhatian}, Proses {row.Proses})
        </p>
        <div className="pt-1 border-t border-slate-100 space-y-1">
          <div className="flex items-center justify-between gap-4">
            <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
              <span className="w-2 h-2 rounded-full bg-[#00A63E]" />
              Aktif
            </span>
            <span className="font-mono font-bold text-slate-900 tabular-nums">
              {row.Aktif}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
              <span className="w-2 h-2 rounded-full bg-[#DC2626]" />
              Perhatian
            </span>
            <span className="font-mono font-bold text-[#DC2626] tabular-nums">
              {row.Perhatian}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
              <span className="w-2 h-2 rounded-full bg-[#0065A4]" />
              Proses
            </span>
            <span className="font-mono font-bold text-[#0065A4] tabular-nums">
              {row.Proses}
            </span>
          </div>
        </div>
        <p className="pt-1 text-[10.5px] font-semibold text-[#0065A4]">
          Klik untuk buka Files Unit {row.unit} →
        </p>
      </div>
    );
  }
);
UnitBreakdownTooltipContent.displayName = 'UnitBreakdownTooltipContent';

interface YAxisTickProps {
  x?: number | string;
  y?: number | string;
  payload?: { value?: string };
  rowByUnit: Map<HospitalUnit, UnitBreakdownChartRow>;
  onSelectUnit: (unit: HospitalUnit) => void;
}

const UnitYAxisTick: React.FC<YAxisTickProps> = React.memo(
  ({ x, y, payload, rowByUnit, onSelectUnit }) => {
    const posX = Number(x ?? 0);
    const posY = Number(y ?? 0);
    const unitName = String(payload?.value ?? '') as HospitalUnit;
    const displayLabel = unitName.length > 20 ? `${unitName.slice(0, 19)}…` : unitName;
    const rowMeta = rowByUnit.get(unitName);

    return (
      <g
        transform={`translate(${posX},${posY})`}
        role="button"
        tabIndex={0}
        aria-label={`Buka dokumen Unit ${unitName}`}
        style={CURSOR_POINTER_STYLE}
        onClick={(e) => {
          e.stopPropagation();
          onSelectUnit(unitName);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelectUnit(unitName);
          }
        }}
      >
        <title>{unitName}</title>
        <text
          x={-8}
          y={0}
          dy={4}
          textAnchor="end"
          fill="#334155"
          fontSize={11}
          fontWeight={600}
          className="hover:fill-[#0065A4] transition-colors motion-reduce:transition-none"
        >
          {displayLabel}
        </text>
        {rowMeta && rowMeta.total === 0 && (
          <text
            x={8}
            y={0}
            dy={4}
            textAnchor="start"
            fill="#94a3b8"
            fontSize={11}
            fontWeight={700}
            style={TABULAR_NUMS_STYLE}
          >
            0
          </text>
        )}
      </g>
    );
  }
);
UnitYAxisTick.displayName = 'UnitYAxisTick';

interface SegmentLabelRenderProps {
  value?: number | string | boolean | null;
  width?: number | string;
  x?: number | string;
  y?: number | string;
  height?: number | string;
  index?: number;
  segment: 'Aktif' | 'Perhatian' | 'Proses';
  rows: readonly UnitBreakdownChartRow[];
}

const SegmentLabelContent: React.FC<SegmentLabelRenderProps> = React.memo(
  ({ value, width, x, y, height, index, segment, rows }) => {
    const val = Number(value ?? 0);
    if (val <= 0) return null;

    const w = Number(width ?? 0);
    const posX = Number(x ?? 0);
    const posY = Number(y ?? 0);
    const h = Number(height ?? 0);
    const idx = typeof index === 'number' ? index : -1;
    const row = idx >= 0 ? rows[idx] : undefined;

    const showTotal =
      segment === 'Proses'
        ? Boolean(row)
        : segment === 'Perhatian'
          ? Boolean(row && row.Perhatian > 0 && row.Proses === 0)
          : Boolean(row && row.Aktif > 0 && row.Perhatian === 0 && row.Proses === 0);

    return (
      <g pointerEvents="none">
        {w >= 22 && (
          <text
            x={posX + w / 2}
            y={posY + h / 2}
            dy={4}
            textAnchor="middle"
            fill="#ffffff"
            fontSize={11}
            fontWeight={700}
            style={TABULAR_NUMS_STYLE}
          >
            {val}
          </text>
        )}
        {showTotal && row && (
          <text
            x={posX + Math.max(0, w) + 8}
            y={posY + h / 2}
            dy={4}
            textAnchor="start"
            fill="#0f172a"
            fontSize={11}
            fontWeight={800}
            style={TABULAR_NUMS_STYLE}
          >
            {row.total}
          </text>
        )}
      </g>
    );
  }
);
SegmentLabelContent.displayName = 'SegmentLabelContent';

const UnitBreakdownChartCardInner: React.FC<UnitBreakdownChartCardProps> = ({
  data,
  onSelectUnit,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const lastScrollTopRef = useRef<number>(0);
  const onSelectUnitRef = useRef(onSelectUnit);
  onSelectUnitRef.current = onSelectUnit;

  const stableSelectUnit = useCallback((unit: HospitalUnit) => {
    onSelectUnitRef.current(unit);
  }, []);

  const rowByUnit = useMemo(() => {
    const map = new Map<HospitalUnit, UnitBreakdownChartRow>();
    for (const row of data) {
      map.set(row.unit, row);
    }
    return map;
  }, [data]);

  const chartHeightStyle = useMemo<React.CSSProperties>(
    () => ({ height: `${Math.max(320, data.length * 36)}px` }),
    [data.length]
  );

  // Preserve scroll position whenever data genuinely updates
  useLayoutEffect(() => {
    const el = scrollContainerRef.current;
    if (el && lastScrollTopRef.current > 0 && el.scrollTop !== lastScrollTopRef.current) {
      el.scrollTop = lastScrollTopRef.current;
    }
  }, [data]);

  const handleScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    lastScrollTopRef.current = e.currentTarget.scrollTop;
  }, []);

  const handleChartClick = useCallback(
    (state: unknown) => {
      const activePayload = (
        state as { activePayload?: Array<{ payload?: UnitBreakdownChartRow }> }
      )?.activePayload;
      const clickedUnit = activePayload?.[0]?.payload?.unit;
      if (clickedUnit) {
        stableSelectUnit(clickedUnit);
      }
    },
    [stableSelectUnit]
  );

  const handleBarClick = useCallback(
    (barData: unknown) => {
      const clickedUnit = (barData as { unit?: HospitalUnit })?.unit;
      if (clickedUnit) {
        stableSelectUnit(clickedUnit);
      }
    },
    [stableSelectUnit]
  );

  const renderYAxisTick = useCallback(
    (props: { x?: number | string; y?: number | string; payload?: { value?: string } }) => (
      <UnitYAxisTick
        key={String(props.payload?.value ?? '')}
        x={props.x}
        y={props.y}
        payload={props.payload}
        rowByUnit={rowByUnit}
        onSelectUnit={stableSelectUnit}
      />
    ),
    [rowByUnit, stableSelectUnit]
  );

  const renderTooltipContent = useCallback(
    (props: TooltipContentProps) => (
      <UnitBreakdownTooltipContent active={props.active} payload={props.payload} />
    ),
    []
  );

  const renderAktifLabel = useCallback(
    (props: {
      value?: number | string | boolean | null;
      width?: number | string;
      x?: number | string;
      y?: number | string;
      height?: number | string;
      index?: number;
    }) => (
      <SegmentLabelContent
        value={props.value}
        width={props.width}
        x={props.x}
        y={props.y}
        height={props.height}
        index={props.index}
        segment="Aktif"
        rows={data}
      />
    ),
    [data]
  );

  const renderPerhatianLabel = useCallback(
    (props: {
      value?: number | string | boolean | null;
      width?: number | string;
      x?: number | string;
      y?: number | string;
      height?: number | string;
      index?: number;
    }) => (
      <SegmentLabelContent
        value={props.value}
        width={props.width}
        x={props.x}
        y={props.y}
        height={props.height}
        index={props.index}
        segment="Perhatian"
        rows={data}
      />
    ),
    [data]
  );

  const renderProsesLabel = useCallback(
    (props: {
      value?: number | string | boolean | null;
      width?: number | string;
      x?: number | string;
      y?: number | string;
      height?: number | string;
      index?: number;
    }) => (
      <SegmentLabelContent
        value={props.value}
        width={props.width}
        x={props.x}
        y={props.y}
        height={props.height}
        index={props.index}
        segment="Proses"
        rows={data}
      />
    ),
    [data]
  );

  return (
    <motion.div
      initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.24, ease: 'easeOut' }}
      className="lg:col-span-7 ios-glass p-5 sm:p-6 flex flex-col transition-shadow duration-200 motion-reduce:transition-none hover:shadow-[0_14px_38px_rgba(0,101,164,0.12)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-200/60">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Breakdown Jumlah Dokumen per Unit ({data.length} Unit)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Diurutkan dari dokumen terbanyak · gulir untuk melihat seluruh unit · klik batang atau nama unit
          </p>
        </div>
        <div className="flex items-center gap-3.5 text-xs font-medium text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#00A63E] ring-1 ring-black/10" />
            Aktif
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#DC2626] ring-1 ring-black/10" />
            Perhatian
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#0065A4] ring-1 ring-black/10" />
            Proses
          </span>
        </div>
      </div>

      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="mt-4 w-full min-w-0 h-[460px] max-h-[460px] overflow-y-auto overflow-x-auto pr-1"
      >
        <div className="w-full min-w-[440px]" style={chartHeightStyle}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              layout="vertical"
              data={data}
              margin={CHART_MARGIN}
              barCategoryGap="22%"
              onClick={handleChartClick}
            >
              <CartesianGrid
                strokeDasharray="3 3"
                stroke="rgba(148,163,184,0.22)"
                horizontal={false}
              />
              <XAxis
                type="number"
                allowDecimals={false}
                tick={X_AXIS_TICK}
                axisLine={AXIS_LINE_STYLE}
                tickLine={false}
                domain={X_AXIS_DOMAIN}
              />
              <YAxis
                type="category"
                dataKey="unit"
                width={148}
                interval={0}
                axisLine={AXIS_LINE_STYLE}
                tickLine={false}
                tick={renderYAxisTick}
              />
              <Tooltip
                isAnimationActive={false}
                cursor={TOOLTIP_CURSOR}
                content={renderTooltipContent}
              />
              <Bar
                key="Aktif"
                dataKey="Aktif"
                stackId="a"
                fill="#00A63E"
                stroke="#ffffff"
                strokeWidth={1.5}
                barSize={20}
                cursor="pointer"
                isAnimationActive={false}
                onClick={handleBarClick}
              >
                <LabelList dataKey="Aktif" content={renderAktifLabel} />
              </Bar>
              <Bar
                key="Perhatian"
                dataKey="Perhatian"
                stackId="a"
                fill="#DC2626"
                stroke="#ffffff"
                strokeWidth={1.5}
                barSize={20}
                cursor="pointer"
                isAnimationActive={false}
                onClick={handleBarClick}
              >
                <LabelList dataKey="Perhatian" content={renderPerhatianLabel} />
              </Bar>
              <Bar
                key="Proses"
                dataKey="Proses"
                stackId="a"
                fill="#0065A4"
                stroke="#ffffff"
                strokeWidth={1.5}
                radius={BAR_RADIUS_PROSES}
                barSize={20}
                cursor="pointer"
                isAnimationActive={false}
                onClick={handleBarClick}
              >
                <LabelList dataKey="Proses" content={renderProsesLabel} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </motion.div>
  );
};

export const UnitBreakdownChartCard = React.memo(
  UnitBreakdownChartCardInner,
  (prevProps, nextProps) => areUnitBreakdownRowsEqual(prevProps.data, nextProps.data)
);

UnitBreakdownChartCard.displayName = 'UnitBreakdownChartCard';
