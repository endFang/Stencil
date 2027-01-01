import React, { useState, useRef, useEffect } from 'react';

interface TooltipProps {
  content: string;
  children: React.ReactNode;
  position?: 'top' | 'bottom' | 'left' | 'right';
  delayMs?: number;
}

export const Tooltip: React.FC<TooltipProps> = ({
  content,
  children,
  position = 'top',
  delayMs = 180,
}) => {
  const [isVisible, setIsVisible] = useState(false);
  const [shouldRender, setShouldRender] = useState(false);
  const timeoutRef = useRef<number | null>(null);
  const hideTimeoutRef = useRef<number | null>(null);

  const showTooltip = () => {
    if (hideTimeoutRef.current) {
      window.clearTimeout(hideTimeoutRef.current);
      hideTimeoutRef.current = null;
    }
    timeoutRef.current = window.setTimeout(() => {
      setShouldRender(true);
      requestAnimationFrame(() => setIsVisible(true));
    }, delayMs);
  };

  const hideTooltip = () => {
    if (timeoutRef.current) {
      window.clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
    setIsVisible(false);
    hideTimeoutRef.current = window.setTimeout(() => {
      setShouldRender(false);
      hideTimeoutRef.current = null;
    }, 160);
  };

  useEffect(() => {
    return () => {
      if (timeoutRef.current) window.clearTimeout(timeoutRef.current);
      if (hideTimeoutRef.current) window.clearTimeout(hideTimeoutRef.current);
    };
  }, []);

  // Anchor transform-origin and subtle directional offset to the trigger (§7 Spatial consistency)
  const getPositionClasses = () => {
    switch (position) {
      case 'bottom':
        return {
          base: 'top-full left-1/2 -translate-x-1/2 mt-2 origin-top',
          hidden: 'opacity-0 scale-95 -translate-y-1',
          visible: 'opacity-100 scale-100 translate-y-0',
        };
      case 'left':
        return {
          base: 'right-full top-1/2 -translate-y-1/2 mr-2 origin-right',
          hidden: 'opacity-0 scale-95 translate-x-1',
          visible: 'opacity-100 scale-100 translate-x-0',
        };
      case 'right':
        return {
          base: 'left-full top-1/2 -translate-y-1/2 ml-2 origin-left',
          hidden: 'opacity-0 scale-95 -translate-x-1',
          visible: 'opacity-100 scale-100 translate-x-0',
        };
      case 'top':
      default:
        return {
          base: 'bottom-full left-1/2 -translate-x-1/2 mb-2 origin-bottom',
          hidden: 'opacity-0 scale-95 translate-y-1',
          visible: 'opacity-100 scale-100 translate-y-0',
        };
    }
  };

  const pos = getPositionClasses();

  return (
    <div
      className="relative inline-flex"
      onMouseEnter={showTooltip}
      onMouseLeave={hideTooltip}
      onFocus={showTooltip}
      onBlur={hideTooltip}
    >
      {children}
      {shouldRender && (
        <div
          role="tooltip"
          className={`absolute z-50 px-2.5 py-1.5 text-[11.5px] font-medium apple-micro-label text-[#f5f5f7] dark:text-[#f5f5f7] bg-[#1d1d1f]/90 dark:bg-[#2c2c2e]/95 backdrop-blur-md rounded-[8px] shadow-[0_8px_20px_-4px_rgba(0,0,0,0.28),0_0_0_0.5px_rgba(255,255,255,0.12)] whitespace-nowrap pointer-events-none transition-[opacity,transform] duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-opacity motion-reduce:transform-none ${pos.base} ${
            isVisible ? pos.visible : pos.hidden
          }`}
        >
          {content}
        </div>
      )}
    </div>
  );
};
