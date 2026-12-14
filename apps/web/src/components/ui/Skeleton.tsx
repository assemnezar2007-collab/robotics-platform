import type { HTMLAttributes } from 'react';
import { cn } from '../../lib/cn';

export type SkeletonVariant = 'text' | 'rect' | 'circle';

export interface SkeletonProps extends HTMLAttributes<HTMLDivElement> {
  variant?: SkeletonVariant;
}

const VARIANT_CLASSES: Record<SkeletonVariant, string> = {
  text: 'h-4 w-full rounded-md',
  rect: 'h-24 w-full rounded-xl',
  circle: 'h-10 w-10 rounded-full',
};

export function Skeleton({
  variant = 'text',
  className,
  ...props
}: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'animate-pulse bg-slate-200/80',
        VARIANT_CLASSES[variant],
        className,
      )}
      {...props}
    />
  );
}
