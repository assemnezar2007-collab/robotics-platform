import type { ReactNode } from 'react';
import { Cpu } from 'lucide-react';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '../../../components/ui';

export interface AuthFormShellProps {
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
}

export function AuthFormShell({
  title,
  subtitle,
  children,
  footer,
}: AuthFormShellProps) {
  return (
    <section className="rp-container py-10 sm:py-14">
      <div className="mx-auto w-full max-w-md">
        <Card className="text-start">
          <CardHeader className="space-y-2">
            <span
              aria-hidden="true"
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-700"
            >
              <Cpu className="h-5 w-5" />
            </span>
            <CardTitle as="h1" className="text-2xl">
              {title}
            </CardTitle>
            {subtitle && <CardDescription>{subtitle}</CardDescription>}
          </CardHeader>
          <CardContent>{children}</CardContent>
          {footer && (
            <CardFooter className="justify-center border-t border-border bg-surface-subtle/40 text-sm text-ink-secondary">
              {footer}
            </CardFooter>
          )}
        </Card>
      </div>
    </section>
  );
}
