import { useState, type HTMLAttributes, type MouseEvent } from 'react';
import { cn } from '../../lib/cn';

export interface SpotlightCardProps extends HTMLAttributes<HTMLDivElement> {
  glowColor?: string;
}

/**
 * Tactile reactive surface with a smooth cursor-following warm orange radial sheen.
 */
export function SpotlightCard({
  glowColor = 'rgba(249, 115, 22, 0.14)',
  className,
  children,
  onMouseMove,
  onMouseLeave,
  ...props
}: SpotlightCardProps) {
  const [pos, setPos] = useState<{ x: number; y: number; active: boolean }>({
    x: 50,
    y: 50,
    active: false,
  });

  const handleMove = (e: MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      setPos({
        x: Math.round(((e.clientX - rect.left) / rect.width) * 100),
        y: Math.round(((e.clientY - rect.top) / rect.height) * 100),
        active: true,
      });
    }
    onMouseMove?.(e);
  };

  const handleLeave = (e: MouseEvent<HTMLDivElement>) => {
    setPos((prev) => ({ ...prev, active: false }));
    onMouseLeave?.(e);
  };

  return (
    <div
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      className={cn(
        'rp-card-lift relative overflow-hidden rounded-2xl border border-border bg-surface-elevated',
        className,
      )}
      {...props}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 transition-opacity duration-300"
        style={{
          opacity: pos.active ? 1 : 0,
          background: `radial-gradient(340px circle at ${pos.x}% ${pos.y}%, ${glowColor}, transparent 70%)`,
        }}
      />
      <div className="relative h-full">{children}</div>
    </div>
  );
}
