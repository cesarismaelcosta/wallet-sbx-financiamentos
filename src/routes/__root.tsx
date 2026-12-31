/**
 * @fileoverview Root Route Layout (Raiz Mestra da Aplicação)
 * @path src/routes/__root.tsx
 * 
 * =========================================================================
 * 🤖 PADRÃO GEMINI PRO ARQUITETURA: TRILHAGEM CONDICIONAL & DESIGN SYSTEM SBX
 * =========================================================================
 * Este módulo atua como a casca HTML fundamental de toda a aplicação TanStack Router.
 * 
 * [MECÂNICA ARQUITETURAL V3 - GOVERNANÇA DE TEMA & ISOLAMENTO DINÂMICO]:
 * 1. {Theme Engine (SBX Design System)}: Injeta o `ThemeProvider` no topo da árvore DOM,
 *    forçando o Light Mode nativo como padrão (`defaultTheme="light"`) e sincronizando
 *    os tokens semânticos em HSL definidos no `index.css`[cite: 1].
 * 2. {Provider Delegation (Trilha do Backoffice)}: O painel interno possui regras 
 *    RBAC pesadas. Se a URL apontar para o backoffice, a raiz permanece "burra" (Dumb Shell)
 *    e delega a autenticação para o `BackofficeGuard`, impedindo que clientes baixem 
 *    código corporativo.
 * 3. {Global State (Trilha de Clientes)}: Para rotas públicas (Wallet, Login, 
 *    Financiamentos, Seguros), o `FinancialAuthProvider` é injetado AQUI na raiz.
 *    Isso garante que a sessão do cliente não morra (unmount) ao navegar entre 
 *    simulações e a tela de login.
 * 4. {Global SEO & CSS Tokens}: Unifica o carregamento de fontes institucionais
 *    (Inter e JetBrains Mono, do próprio site: `lib/fonts.ts`) e compilação do `index.css` (Tailwind + Shadcn UI)[cite: 1].
 *
 * [SCRIPT DO TEMA]: leva o código do pedido (`router.options.ssr.nonce`), exigido pela CSP (lib/security-headers.ts).
 *
 * Histórico:
 * - 30/12/2026: código do pedido no script do tema (v207).
 * - 29/12/2026: fontes do próprio site, no lugar do Google Fonts; sai a Plus Jakarta Sans, sem uso (v177).
 * 
 * @author César Ismael Pereira da Costa
 * @author Gemini Pro
 */

import { Outlet, Link, createRootRoute, HeadContent, Scripts, useRouter, useRouterState } from "@tanstack/react-router";
import { FinancialAuthProvider } from "@/integrations/auth/FinancialAuthContext";
import { ThemeProvider } from "@/design-system/sbx-design-system-9f1c03/components/ThemeProvider";
import { Toaster } from "@/design-system/sbx-design-system-9f1c03/components/ui/sonner";
import { MAIN_FONT_LINKS } from "@/lib/fonts";
import appCss from "../index.css?url";

// =========================================================================
// 🧩 COMPONENTE DE FALLBACK: 404 (Página Não Encontrada)
// =========================================================================
function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Página não encontrada</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          A página que você está procurando não existe, foi movida ou a sessão expirou.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Voltar ao Início
          </Link>
        </div>
      </div>
    </div>
  );
}

// =========================================================================
// 🗺️ DEFINIÇÃO DA ROTA RAIZ (Cabeçalho Global, SEO e Tipografia)
// =========================================================================
export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Wallet SBX — Serviços Financeiros" },
      { name: "description", content: "Financiamento de veículos e imóveis, parcelamento no cartão, empréstimo com garantia e seguro auto para clientes Superbid. Simule 100% online." },
      { property: "og:title", content: "Wallet SBX — Serviços Financeiros" },
      { property: "og:description", content: "Financiamento de veículos e imóveis, parcelamento no cartão, empréstimo com garantia e seguro auto para clientes Superbid. Simule 100% online." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      // Favicon: pastilha sbX e-trade (public/assets/home/sbx-e-trade-dark.png), em public/
      { rel: "icon", href: "/favicon.ico", sizes: "48x48" },
      { rel: "icon", type: "image/png", href: "/favicon-32.png", sizes: "32x32" },
      { rel: "icon", type: "image/png", href: "/favicon-192.png", sizes: "192x192" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png", sizes: "180x180" },
      // Fontes do alto da página, pedidas antes de o navegador ler o CSS
      ...MAIN_FONT_LINKS,
      { rel: "stylesheet", href: appCss },
    ],
  }),
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
});

// =========================================================================
// 🏛️ COMPONENTE MESTRE DA APLICAÇÃO (Root Shell)
// =========================================================================
function RootComponent() {
  // Observabilidade em tempo real da URL para decisões de contexto e injeção de segurança
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const isBackoffice = pathname.startsWith('/backoffice');
  // Código do pedido (só no servidor) que autoriza o script do tema na CSP
  const nonce = useRouter().options.ssr?.nonce;

  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head>
        {/* 🎨 [ANTI-FLASH DE TEMA]: aplica a classe `dark`/`light` no <html> ANTES
            do primeiro paint. Sem isso, o HTML vindo do SSR chega sem classe de
            tema e o ThemeProvider só a aplica num useEffect (depois da
            hidratação) -- em toda carga completa de página (ex: vindo da
            Superbid, ou redirect do orquestrador) a tela piscava clara, com os
            skeletons em modo claro, mesmo com `sbx-theme = dark` salvo. Mesma
            chave e mesmas regras do ThemeProvider (default: light). */}
        <script
          nonce={nonce}
          suppressHydrationWarning // o navegador esconde o nonce, e o React veria uma diferença
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('sbx-theme')||'light';if(t==='system'){t=window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'}var r=document.documentElement;r.classList.remove('light','dark');r.classList.add(t);r.style.colorScheme=t}catch(e){}})();`,
          }}
        />
        <HeadContent />
      </head>
      <body>
        {/* =====================================================================
            🎨 CAMADA GLOBAL DE DESIGN SYSTEM (SBX Theme Provider)
            Força Light Mode como baseline institucional e disponibiliza alternância
            dinâmica de classes CSS no root do documento.[cite: 1]
           ===================================================================== */}
        <ThemeProvider defaultTheme="light" storageKey="sbx-theme">
          {isBackoffice ? (
            // ===================================================================
            // 🛑 TRILHA BACKOFFICE (Zero Provider Injection)
            // ===================================================================
            // A raiz não injeta contexto de cliente. O BackofficeGuard 
            // (em backoffice.lazy.tsx) assumirá a segurança corporativa e RBAC.
            <>
              <Outlet />
              {/* Avisos (toast) do backoffice e do Screening. Sem ele, toast.error/success não aparece. */}
              <Toaster />
              <Scripts />
            </>
          ) : (
            // ===================================================================
            // 🟢 TRILHA CLIENTES (Financial Auth Injection)
            // ===================================================================
            // Protege rotas como /produtos, /financiamentos, /parcelamento, /seguros, /emprestimos e /accounts/signin.
            // Envelopar aqui previne a destruição da sessão durante transições de URL.
            <FinancialAuthProvider>
              <Outlet />
              <Scripts />
            </FinancialAuthProvider>
          )}
        </ThemeProvider>
      </body>
    </html>
  );
}