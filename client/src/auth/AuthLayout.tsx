import type { ReactNode } from 'react';

interface AuthLayoutProps {
  title: string;
  intro?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
}

export function AuthLayout({ title, intro, children, footer }: AuthLayoutProps) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center px-5 py-10">
      <img src="/icon.svg" alt="" className="mb-6 size-11" />
      <h1 className="text-2xl font-semibold text-balance">{title}</h1>
      {intro && <p className="mt-2 text-muted">{intro}</p>}
      {children && <div className="mt-6">{children}</div>}
      {footer && <p className="mt-6 text-muted">{footer}</p>}
    </main>
  );
}

export const linkClass = 'font-medium text-accent underline underline-offset-2';
