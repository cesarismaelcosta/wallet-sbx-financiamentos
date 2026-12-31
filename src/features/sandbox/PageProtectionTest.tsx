/**
 * @fileoverview Bloco do Sandbox que testa a proteção das páginas (CSP e iframe) no navegador de quem clica
 * @path src/features/sandbox/PageProtectionTest.tsx
 *
 * Um botão roda as linhas de `page-protection.ts` e mostra cada uma com "Certo" ou "Errado". Aparece no fim do Sandbox,
 * com ou sem o login da Superbid, e vale para o ambiente aberto (dev, homologação ou produção).
 * Usado por: src/routes/backoffice.sandbox.lazy.tsx.
 *
 * Histórico:
 * - 30/12/2026: criação (v208).
 */
import { useState } from "react";
import { CheckCircle2, Loader2, ShieldCheck, XCircle } from "lucide-react";
import { runProtectionTest, type ProtectionResult } from "./page-protection";

/** Bloco "Proteção das páginas": botão e resultado por linha. */
export function PageProtectionTest() {
  const [results, setResults] = useState<ProtectionResult[] | null>(null);
  const [running, setRunning] = useState(false);
  const wrong = results?.filter((result) => !result.ok).length ?? 0;

  /** Roda o teste; o botão fica travado até o fim. */
  const run = async () => {
    setRunning(true);
    setResults(null);
    try {
      setResults(await runProtectionTest(import.meta.env.VITE_SUPABASE_URL));
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-4 pt-4 border-t border-neutral-200 dark:border-neutral-800">
      <div className="space-y-2">
        <h2 className="text-xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">Proteção das páginas</h2>
        <p className="text-xs text-neutral-500 dark:text-neutral-400 max-w-4xl leading-relaxed">
          Confere, neste ambiente, se o navegador deixa passar o que a Wallet usa e bloqueia o resto (CSP e iframe). Nenhum
          dado seu é enviado. Leva de 10 a 20 segundos.
        </p>
      </div>

      <button
        type="button"
        onClick={run}
        disabled={running}
        className="inline-flex items-center gap-1 text-[11px] font-bold text-neutral-700 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-neutral-100 hover:underline bg-transparent border-none cursor-pointer p-0 disabled:opacity-70"
      >
        {running ? <Loader2 className="h-3 w-3 animate-spin" /> : <ShieldCheck className="h-3 w-3 text-[#2246A7]" />}
        {running ? "Testando..." : "Testar proteção das páginas"}
      </button>

      {results && (
        <>
          <p role="status" className="text-xs font-bold text-neutral-900 dark:text-neutral-100">
            {wrong === 0 ? "Tudo certo: a proteção está funcionando." : `${wrong} de ${results.length} com erro.`}
          </p>
          <div className="overflow-x-auto">
            <table className="w-full max-w-4xl text-[11px] border border-neutral-200 dark:border-neutral-800">
              <thead>
                <tr className="bg-neutral-50 dark:bg-neutral-900 text-left text-neutral-700 dark:text-neutral-300">
                  <th className="p-2 font-bold">Teste</th>
                  <th className="p-2 font-bold">Tem de</th>
                  <th className="p-2 font-bold">Resultado</th>
                </tr>
              </thead>
              <tbody>
                {results.map((result) => (
                  <tr key={result.label} className="border-t border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-400">
                    <td className="p-2">{result.label}</td>
                    <td className="p-2">{result.expected}</td>
                    <td className="p-2">
                      <span className={`inline-flex items-center gap-1 font-bold ${result.ok ? "text-neutral-900 dark:text-neutral-100" : "text-destructive"}`}>
                        {result.ok ? <CheckCircle2 className="h-3 w-3 text-[#2246A7]" /> : <XCircle className="h-3 w-3" />}
                        {result.ok ? "Certo" : "Errado"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
