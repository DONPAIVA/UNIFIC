import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { Toaster } from "@/components/ui/sonner";
import { MatrixBackground } from "@/components/site/MatrixBackground";
import { usePresenca } from "@/lib/usePresenca";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: Error; reset: () => void }) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Brasil Rastreios | Rastreamento de Encomendas em Tempo Real" },
      { name: "description", content: "Rastreie sua encomenda do Mercado Livre, Shopee, Amazon, OLX e Magalu em tempo real, com mapa ao vivo e entrega garantida em 15 dias." },
      { name: "author", content: "Brasil Rastreios Logística" },
      { property: "og:title", content: "Brasil Rastreios | Rastreamento de Encomendas em Tempo Real" },
      { property: "og:description", content: "Rastreie sua encomenda do Mercado Livre, Shopee, Amazon, OLX e Magalu em tempo real, com mapa ao vivo e entrega garantida em 15 dias." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: "Brasil Rastreios | Rastreamento de Encomendas em Tempo Real" },
      { name: "twitter:description", content: "Rastreie sua encomenda do Mercado Livre, Shopee, Amazon, OLX e Magalu em tempo real, com mapa ao vivo e entrega garantida em 15 dias." },
      { property: "og:image", content: "https://pub-bb2e103a32db4e198524a2e9ed8f35b4.r2.dev/1d72a86b3cbe0e2632ffdac611ab8c94/id-preview-eef9726c--134f4d13-045e-4ed5-9f6c-a2745179a2a4.lovable.app-1786559391991.png" },
      { name: "twitter:image", content: "https://pub-bb2e103a32db4e198524a2e9ed8f35b4.r2.dev/1d72a86b3cbe0e2632ffdac611ab8c94/id-preview-eef9726c--134f4d13-045e-4ed5-9f6c-a2745179a2a4.lovable.app-1786559391991.png" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Roboto:wght@400;500;700&family=Roboto+Condensed:wght@600;700&display=swap",
      },
      { rel: "icon", href: "/logo-brasil-rastreios-v2.webp", type: "image/webp" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  /*
   * O fundo Matrix é do PAINEL, não do site.
   *
   * Na área pública — rastreio, cotação, nota fiscal, login — quem vê é o
   * cliente final, e ali o que vale é o azul da marca, o mesmo do cabeçalho e
   * do rodapé. Chuva de caracteres verde ali dentro parece outro produto.
   *
   * No /centralml o efeito fica: é a sua área de operação.
   */
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const ehPainel = pathname.startsWith("/centralml");

  // Batida de presença do site inteiro — alimenta a aba "Ao vivo" do painel.
  usePresenca();

  return (
    <QueryClientProvider client={queryClient}>
      {ehPainel && <MatrixBackground />}
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <Outlet />
      <Toaster richColors position="top-center" />
    </QueryClientProvider>
  );
}
