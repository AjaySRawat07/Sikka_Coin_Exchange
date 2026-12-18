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

export function CandlestickChart({
  datasetKey,
  candles,
  volumes,
  precision,
}: {
  datasetKey: string;
  candles: CandlestickData<UTCTimestamp>[];
  volumes: HistogramData<UTCTimestamp>[];
  precision: number;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const loadedDatasetKeyRef = useRef<string | null>(null);
  const loadedCountRef = useRef<number>(0);
  const lastCandleTimeRef = useRef<UTCTimestamp | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const chart = createChart(container, {
      layout: {
        background: {
          type: ColorType.Solid,
          color: "#131720",
        },
        textColor: "#94A3B8",
      },
      grid: {
        vertLines: { color: "rgba(255, 255, 255, 0.035)" },
        horzLines: { color: "rgba(255, 255, 255, 0.035)" },
      },
      crosshair: {
        vertLine: { color: "rgba(255, 255, 255, 0.18)" },
        horzLine: { color: "rgba(255, 255, 255, 0.18)" },
      },
      rightPriceScale: {
        borderColor: "rgba(255, 255, 255, 0.06)",
      },
      timeScale: {
        borderColor: "rgba(255, 255, 255, 0.06)",
        timeVisible: true,
        secondsVisible: false,
      },
      width: container.clientWidth,
      height: container.clientHeight || 420,
    });

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: "#10B981",
      downColor: "#F43F5E",
      borderVisible: false,
      wickUpColor: "#10B981",
      wickDownColor: "#F43F5E",
      priceFormat: {
        type: "price",
        precision,
        minMove: 1 / 10 ** precision,
      },
    });

    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: "volume" },
      priceScaleId: "",
    });
    volumeSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.82, bottom: 0 },
    });

    chartRef.current = chart;
    candleSeriesRef.current = candleSeries;
    volumeSeriesRef.current = volumeSeries;
    loadedDatasetKeyRef.current = null;
    loadedCountRef.current = 0;
    lastCandleTimeRef.current = null;

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) {
        chart.applyOptions({ width: Math.floor(width), height: Math.floor(height) });
      }
    });
    resizeObserver.observe(container);

    return () => {
      resizeObserver.disconnect();
      chart.remove();
      chartRef.current = null;
      candleSeriesRef.current = null;
      volumeSeriesRef.current = null;
    };
  }, [precision]);

  useEffect(() => {
    const candleSeries = candleSeriesRef.current;
    const volumeSeries = volumeSeriesRef.current;
    if (!candleSeries || !volumeSeries || candles.length === 0) return;

    const latestCandle = candles[candles.length - 1];
    const latestVolume = volumes[volumes.length - 1];
    const isNewDataset = loadedDatasetKeyRef.current !== datasetKey;
    const didHistoryJump =
      loadedCountRef.current <= 1 && candles.length > 1;
    const isBackwardsTime =
      lastCandleTimeRef.current !== null &&
      latestCandle !== undefined &&
      latestCandle.time < lastCandleTimeRef.current;

    if (isNewDataset || didHistoryJump || isBackwardsTime) {
      candleSeries.setData(candles);
      volumeSeries.setData(volumes);
      if (isNewDataset || didHistoryJump) {
        chartRef.current?.timeScale().fitContent();
      }
      loadedDatasetKeyRef.current = datasetKey;
      loadedCountRef.current = candles.length;
      lastCandleTimeRef.current = latestCandle?.time ?? null;
      return;
    }

    // Incremental tick update: preserves user pan/zoom completely
    if (latestCandle) {
      candleSeries.update(latestCandle);
      lastCandleTimeRef.current = latestCandle.time;
    }
    if (latestVolume) {
      volumeSeries.update(latestVolume);
    }
    loadedCountRef.current = candles.length;
  }, [datasetKey, candles, volumes]);

  return <div ref={containerRef} className="h-full min-h-[380px] w-full" />;
}
