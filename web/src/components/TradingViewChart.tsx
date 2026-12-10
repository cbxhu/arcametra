import { useEffect, useRef, useState } from 'react';

/**
 * Safely removes a TradingView widget, handling cases where the widget
 * may have already removed its own DOM nodes or the container is gone.
 * Handles React 18 Strict Mode double-invoke in development.
 */
function safeRemoveWidget(widget: any): void {
  if (!widget) return;
  
  try {
    // First check if the widget's container still exists in the DOM
    // TradingView widget stores container id in _containerId (not _container_id)
    const containerId = widget._containerId || widget._container_id;
    if (containerId) {
      const container = document.getElementById(containerId);
      if (!container || !container.parentNode) {
        // Container already removed from DOM, widget likely cleaned itself up
        return;
      }
    }
    // Call widget's remove method
    if (typeof widget.remove === 'function') {
      widget.remove();
    }
  } catch (err) {
    // Ignore "node not a child" / "removeChild" errors - widget already cleaned up
    const msg = err instanceof Error ? err.message : String(err);
    if (!msg.includes('not a child') && !msg.includes('removeChild')) {
      console.warn('[TradingViewChart] Widget remove warning:', msg);
    }
  }
}

/**
 * Force cleanup any leftover TradingView DOM nodes
 * Used as a last resort when normal cleanup fails
 */
function forceCleanupContainer(containerId: string): void {
  try {
    const container = document.getElementById(containerId);
    if (container) {
      // Remove all children
      while (container.firstChild) {
        container.removeChild(container.firstChild);
      }
    }
  } catch {
    // Ignore - best effort cleanup
  }
}

interface TradingViewChartProps {
  symbol: string;
  height?: number;
  theme?: 'dark' | 'light';
}

/**
 * TradingView Advanced Chart widget wrapper.
 * Only ONE widget instance exists at a time - torn down and recreated on symbol change.
 * Lazy-loaded to avoid blocking main bundle.
 */
export function TradingViewChart({ symbol, height = 420, theme = 'dark' }: TradingViewChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetRef = useRef<any>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Track initialization to handle React 18 Strict Mode double-invoke
  const initializedRef = useRef(false);
  const cleanupInProgressRef = useRef(false);

  useEffect(() => {
    // Skip if already initialized for this symbol/theme/height (React 18 Strict Mode double-invoke)
    if (initializedRef.current && widgetRef.current) {
      return;
    }
    
    let mounted = true;
    let scriptLoaded = false;
    let widgetCreated = false;

    const loadWidget = async () => {
      // Clean up previous widget if any
      if (widgetRef.current) {
        safeRemoveWidget(widgetRef.current);
        widgetRef.current = null;
      }

      if (!containerRef.current) return;

      setIsLoading(true);
      setError(null);

      // Ensure TradingView script is loaded
      if (!scriptLoaded) {
        await loadTradingViewScript();
        scriptLoaded = true;
      }

      if (!mounted || !containerRef.current) return;

      try {
        // @ts-ignore - TradingView widget global
        widgetRef.current = new window.TradingView.widget({
          symbol,
          interval: '15',
          container_id: containerRef.current.id,
          library_path: 'https://s3.tradingview.com/tv.js',
          locale: 'en',
          theme,
          timezone: 'UTC',
          hide_top_toolbar: false,
          hide_legend: false,
          save_image: false,
          withdateranges: true,
          style: '1',
          toolbar_bg: theme === 'dark' ? '#1e1e1e' : '#f0f3f5',
          studies: [],
          overrides: {
            'paneProperties.background': theme === 'dark' ? '#131722' : '#ffffff',
            'paneProperties.vertGridProperties.color': theme === 'dark' ? '#2a2e39' : '#e1e3e6',
            'paneProperties.horzGridProperties.color': theme === 'dark' ? '#2a2e39' : '#e1e3e6',
            'scalesProperties.textColor': theme === 'dark' ? '#787b86' : '#787b86',
            'mainSeriesProperties.candleStyle.upColor': '#26a69a',
            'mainSeriesProperties.candleStyle.downColor': '#ef5350',
            'mainSeriesProperties.candleStyle.borderUpColor': '#26a69a',
            'mainSeriesProperties.candleStyle.borderDownColor': '#ef5350',
            'mainSeriesProperties.candleStyle.wickUpColor': '#26a69a',
            'mainSeriesProperties.candleStyle.wickDownColor': '#ef5350',
          },
          disabled_features: [
            'header_symbol_search',
            'header_chart_type',
            'header_compare',
            'header_undo_redo',
            'header_screenshot',
            'volume_force_overlay',
          ],
          enabled_features: [],
        });

        widgetCreated = true;
        initializedRef.current = true;

        // Widget loaded callback
        widgetRef.current.onChartReady(() => {
          if (mounted) setIsLoading(false);
        });

        // Error handling
        widgetRef.current.onError?.((err: any) => {
          console.error('[TradingViewChart] Widget error:', err);
          if (mounted) {
            setIsLoading(false);
            setError('Failed to load chart');
          }
        });
      } catch (err) {
        console.error('[TradingViewChart] Failed to create widget:', err);
        if (mounted) {
          setIsLoading(false);
          setError('Failed to initialize chart');
        }
      }
    };

    loadWidget();

    return () => {
      mounted = false;
      // Prevent concurrent cleanup calls
      if (cleanupInProgressRef.current) return;
      cleanupInProgressRef.current = true;
      
      // Only cleanup if widget was actually created
      if (widgetRef.current && widgetCreated) {
        safeRemoveWidget(widgetRef.current);
      } else if (widgetRef.current) {
        // Widget ref exists but wasn't fully created - force cleanup container
        forceCleanupContainer(containerRef.current?.id ?? '');
      }
      widgetRef.current = null;
      
      // Reset initialization flag when symbol/theme/height changes
      // (This effect re-runs with new deps, so we allow re-initialization)
      if (!mounted) {
        initializedRef.current = false;
      }
      cleanupInProgressRef.current = false;
    };
  }, [symbol, theme, height]);

  // Use a STABLE container ID that doesn't change with symbol
  // This prevents React from creating a new DOM element on symbol change
  const containerId = useRef('tv-chart-container').current;

  if (error) {
    return (
      <div
        ref={containerRef}
        id={containerId}
        style={{
          width: '100%',
          height,
          background: '#1e1e1e',
          borderRadius: '8px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: '#ef5350',
          fontSize: '14px',
        }}
      >
        {error}
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      id={containerId}
      style={{
        width: '100%',
        height,
        minHeight: height,
        background: '#131722',
        borderRadius: '8px',
        overflow: 'hidden',
        position: 'relative',
      }}
    >
      {isLoading && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'rgba(19, 23, 34, 0.9)',
            zIndex: 10,
            color: '#787b86',
            fontSize: '14px',
          }}
        >
          Loading chart...
        </div>
      )}
    </div>
  );
}

function loadTradingViewScript(): Promise<void> {
  return new Promise((resolve, reject) => {
    // Check if already loaded
    // @ts-ignore
    if (window.TradingView?.widget) {
      resolve();
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://s3.tradingview.com/tv.js';
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Failed to load TradingView script'));
    document.head.appendChild(script);
  });
}

// Type augmentation for TradingView global
declare global {
  interface Window {
    TradingView: {
      widget: any;
    };
  }
}