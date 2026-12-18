"use client";

import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

interface Props {
  title: string;
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class PanelErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: "" };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || "Unexpected panel error",
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[PanelErrorBoundary:${this.props.title}]`, error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-full min-h-[180px] flex-col items-center justify-center gap-2 rounded-xl border border-border bg-card p-6 text-center">
          <AlertTriangle className="size-5 text-sell" />
          <p className="text-sm font-medium">{this.props.title} unavailable</p>
          <p className="max-w-xs text-xs text-muted-foreground">{this.state.message}</p>
          <Button
            type="button"
            size="xs"
            variant="outline"
            className="mt-1 gap-1.5"
            onClick={() => this.setState({ hasError: false, message: "" })}
          >
            <RotateCcw className="size-3" />
            Reload panel
          </Button>
        </div>
      );
    }

    return this.props.children;
  }
}
