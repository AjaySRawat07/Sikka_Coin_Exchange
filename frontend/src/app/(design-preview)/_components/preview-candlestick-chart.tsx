"use client";

import { useEffect, useRef } from "react";
import {
  CandlestickSeries,
  ColorType,
  HistogramSeries,
  createChart,
  type CandlestickData,
  type HistogramData,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from "lightweight-charts";
import type { ChartPalette } from "../_lib/preview-config";

export function PreviewCandlestickChart({
  datasetKey,
  candles,
  volumes,
  precision,
  palette,
}: {
  datasetKey: string;
  candles: CandlestickData<UTCTimestamp>[];
  volumes: HistogramData<UTCTimestamp>[];
  precision: number;
  palette: ChartPalette;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const loadedKeyRef = useRef<string | null>(null);
  const initialPaletteRef = useRef<ChartPalette>(palette);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const initialPalette = initialPaletteRef.current;

    const chart = createChart(container, {
      layout: {
        background: { type: ColorType.Solid, color: initialPalette.bg },
        textColor: initialPalette.text,
        fontFamily: "var(--dp-font-mono), ui-monospace, monospace",
        fontSize: 11,
      },
      grid: {
        vertLines: { color: initialPalette.grid },
        horzLines: { color: initialPalette.grid },
      },
      crosshair: {
        vertLine: { color: initialPalette.crosshair },
        horzLine: { color: initialPalette.crosshair },
      },
      rightPriceScale: {
        borderColor: initialPalette.border,
      },
      timeScale: {
        borderColor: initialPalette.border,
        timeVisible: true,
        secondsVisible: false,
      },
      width: container.clientWidth || 640,
      height: container.clientHeight || 380,
    });

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: initialPalette.up,
      downColor: initialPalette.down,
      borderVisible: false,
      wickUpColor: initialPalette.up,
      wickDownColor: initialPalette.down,
      priceFormat: {
        type: "price",
        precision,
        minMove: 1 / 10 ** precision,
      },
    });

    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: "volume" },
      priceScaleId: "",
      lastValueVisible: false,
      priceLineVisible: false,
    });
    volumeSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.82, bottom: 0 },
    });

    chartRef.current = chart;
    candleSeriesRef.current = candleSeries;
    volumeSeriesRef.current = volumeSeries;
    loadedKeyRef.current = null;

    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) {
        chart.applyOptions({
          width: Math.floor(width),
          height: Math.floor(height),
        });
      }
    });
    ro.observe(container);

    return () => {
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
      candleSeriesRef.current = null;
      volumeSeriesRef.current = null;
    };
  }, [precision]);

  // Re-apply theme colors dynamically without resetting zoom/pan
  useEffect(() => {
    initialPaletteRef.current = palette;
    chartRef.current?.applyOptions({
      layout: {
        background: { type: ColorType.Solid, color: palette.bg },
        textColor: palette.text,
      },
      grid: {
        vertLines: { color: palette.grid },
        horzLines: { color: palette.grid },
      },
      crosshair: {
        vertLine: { color: palette.crosshair },
        horzLine: { color: palette.crosshair },
      },
      rightPriceScale: { borderColor: palette.border },
      timeScale: { borderColor: palette.border },
    });
    candleSeriesRef.current?.applyOptions({
      upColor: palette.up,
      downColor: palette.down,
      wickUpColor: palette.up,
      wickDownColor: palette.down,
    });
  }, [palette]);

  // Incremental tick updates preserve viewport pan/zoom
  useEffect(() => {
    const candleSeries = candleSeriesRef.current;
    const volumeSeries = volumeSeriesRef.current;
    if (!candleSeries || !volumeSeries || candles.length === 0) return;

    if (loadedKeyRef.current !== datasetKey) {
      candleSeries.setData(candles);
      volumeSeries.setData(volumes);
      chartRef.current?.timeScale().fitContent();
      loadedKeyRef.current = datasetKey;
      return;
    }

    const lastCandle = candles[candles.length - 1];
    const lastVol = volumes[volumes.length - 1];
    if (lastCandle) candleSeries.update(lastCandle);
    if (lastVol) volumeSeries.update(lastVol);
  }, [datasetKey, candles, volumes]);

  return (
    <div
      ref={containerRef}
      aria-label="Candlestick price chart"
      className="h-full min-h-[180px] w-full"
    />
  );
}
