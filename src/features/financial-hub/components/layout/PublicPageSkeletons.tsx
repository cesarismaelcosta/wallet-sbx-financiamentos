/**
 * @fileoverview Skeletons das páginas sem login: home (/produtos) e lista de ofertas
 * @path src/features/financial-hub/components/layout/PublicPageSkeletons.tsx
 *
 * Os mesmos skeletons do layout de /produtos (`produtos.lazy.tsx`, `LayoutSkeleton`), em arquivo
 * próprio para a ponte /gate também usar: enquanto a ponte trabalha, ela mostra o skeleton da
 * página para onde vai (home, lista de ofertas ou jornada), e a troca não é percebida.
 *
 * @author César Ismael Pereira da Costa
 * @author Gemini Pro (Architectural Mechanics)
 * @author Claude
 */

import { useTheme } from "@/design-system/sbx-design-system-9f1c03/components/ThemeProvider";
import { PanelHeader } from "@/features/financial-hub/components/layout/PanelHeader";
import { CardOfferVSkeleton } from "@/features/financial-hub/components/shared/renderes/CardOfferVSkeleton";

// ============================================================================
// SKELETONS
// ============================================================================

/** Skeleton da lista de ofertas: header e a grade de cards (mesmo layout da página). */
export function OffersSkeleton() {
  const { setTheme, resolvedTheme } = useTheme();
  const nightMode = resolvedTheme === "dark";

  return (
    <div className="min-h-screen bg-white dark:bg-neutral-950 pb-20 transition-colors">
      <PanelHeader showNav={false} showAuth={true} nightMode={nightMode} onToggleNightMode={() => setTheme(nightMode ? "light" : "dark")} />
      <main className="max-w-7xl mx-auto px-4 pt-[80px] pb-8 animate-pulse">
        <div className="pt-2 pb-6">
          <div className="h-4 w-24 bg-neutral-100 dark:bg-neutral-800 rounded-none" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
            <CardOfferVSkeleton key={i} />
          ))}
        </div>
      </main>
    </div>
  );
}

/**
 * 🎨 [PLACEHOLDER ESTRUTURAL]
 */
export function HomeSkeleton() {
  const { theme, setTheme, resolvedTheme } = useTheme();
  const nightMode = resolvedTheme === "dark";
  const skeletonSections = [
    { isHero: true, isReverse: false },
    { isHero: false, isReverse: false },
    { isHero: false, isReverse: true },
    { isHero: false, isReverse: false },
  ];

  return (
    <div className="bg-white min-h-screen antialiased font-sans overflow-x-hidden relative flex flex-col">
      <PanelHeader showNav={true} showAuth={true} links={[]} nightMode={nightMode} onToggleNightMode={() => setTheme(nightMode ? "light" : "dark")} />

      <div className="flex-1">
        {skeletonSections.map((section, index) => (
          <section
            key={index}
            className={`relative bg-white border-b border-gray-100 overflow-hidden ${
              section.isHero ? "pt-28 pb-10 md:pt-32 md:pb-12" : "py-10 md:py-12"
            }`}
          >
            <div className="max-w-7xl mx-auto px-6 relative z-10 animate-pulse">
              <div
                className={`flex flex-col ${
                  section.isReverse ? "lg:flex-row-reverse" : "lg:flex-row"
                } items-center justify-between gap-8 lg:gap-12`}
              >
                <div className="w-full lg:w-6/12 space-y-5">
                  <div className="flex flex-row items-center gap-4 -ml-2 sm:block sm:ml-0">
                    <div className="w-24 h-24 sm:hidden flex-shrink-0 bg-slate-100 rounded-full"></div>
                    <div className="space-y-4 flex-1 mt-2 sm:mt-0">
                      <div className="h-6 w-24 bg-slate-100 rounded-full"></div>
                      <div className="space-y-2">
                        <div className="h-8 md:h-10 w-3/4 bg-slate-100 rounded-lg"></div>
                        <div className="h-8 md:h-10 w-1/2 bg-slate-100 rounded-lg"></div>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2 pt-2">
                    <div className="h-4 w-full bg-slate-50 rounded"></div>
                    <div className="h-4 w-5/6 bg-slate-50 rounded"></div>
                    <div className="h-4 w-4/6 bg-slate-50 rounded"></div>
                  </div>

                  {section.isHero ? (
                    <div className="border-t border-gray-100 pt-5 space-y-4">
                      <div className="h-12 w-full bg-slate-50 rounded-lg"></div>
                      <div className="h-12 w-full bg-slate-50 rounded-lg"></div>
                      <div className="pt-2">
                        <div className="h-10 w-full md:w-40 bg-slate-100 rounded-lg"></div>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-6">
                        <div className="h-24 bg-slate-50 rounded-xl"></div>
                        <div className="h-24 bg-slate-50 rounded-xl"></div>
                      </div>
                      <div className="flex flex-col md:flex-row gap-4 pt-4">
                        <div className="h-10 w-full md:w-48 bg-slate-100 rounded-lg"></div>
                        <div className="h-10 w-full md:w-48 bg-slate-50 rounded-lg"></div>
                      </div>
                    </>
                  )}
                </div>

                <div className="hidden sm:flex w-full lg:w-5/12 justify-center mt-8 lg:mt-0">
                  <div className="w-full max-w-sm aspect-square bg-slate-50/50 rounded-full flex items-center justify-center">
                    <div className="w-3/4 h-3/4 bg-slate-100 rounded-2xl rotate-3"></div>
                  </div>
                </div>
              </div>
            </div>
          </section>
        ))}
      </div>

      <footer className="w-full pt-10 pb-40 md:py-10 mt-auto bg-black border-t border-gray-800">
        <div className="container mx-auto px-6 flex flex-col items-center gap-4 text-center animate-pulse">
          <div className="h-20 w-20 rounded-md bg-gray-800"></div>
          <div className="h-3 w-48 bg-gray-800 rounded mt-2"></div>
          <div className="h-3 w-64 bg-gray-800 rounded"></div>
        </div>
      </footer>
    </div>
  );
}
