/**
 * @fileoverview Teste da tela padrão de erro do cliente e da resposta do limite de uso (rate limit)
 * @path src/test/erro-padrao-e-limite.test.tsx
 *
 * Confere: o `ErrorCountdown` com o erro técnico entre parênteses e em letra menor (e sem nada a mais quando não há
 * detalhe, como nas jornadas); o passo inexistente da jornada na tela padrão; o termo sem o nome do parceiro; e o
 * limite por IP respondendo como indisponibilidade, sem dizer que é limite, em `_shared/server.ts`.
 *
 * Histórico:
 * - 28/12/2026: `ErrorCountdown` importado do arquivo próprio: o teste roda sem `.env`.
 * - 27/12/2026: criação.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/design-system/sbx-design-system-9f1c03/components/ThemeProvider", () => ({ useTheme: () => ({ resolvedTheme: "light" }) }));

import { ErrorCountdown } from "@/features/financial-hub/components/shared/ErrorCountdown";

/** Código do arquivo, sem os comentários. */
const source = (path: string) =>
  readFileSync(resolve(__dirname, path), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

describe("tela padrão de erro (ErrorCountdown)", () => {
  it("com detalhe: o erro técnico entre parênteses, em letra menor, depois do texto", () => {
    const box = document.createElement("div");
    box.innerHTML = renderToStaticMarkup(
      <ErrorCountdown message="Não foi possível carregar as suas simulações." detail="NETWORK_ERROR" onRetry={() => {}} />,
    );
    expect(box.textContent).toContain("Não foi possível carregar as suas simulações. (NETWORK_ERROR)");
    const detail = [...box.querySelectorAll("span")].find((s) => s.textContent === " (NETWORK_ERROR)");
    expect(detail?.className).toContain("text-xs");
    expect(box.textContent).toContain("Tentar Novamente Agora");
  });

  it("sem detalhe (jornadas): igual a antes, sem parênteses", () => {
    const html = renderToStaticMarkup(<ErrorCountdown message="Sessão expirada." fallbackUrl="/" />);
    expect(html).toContain("Sessão expirada.");
    expect(html).not.toContain("(");
    expect(html).toContain("Retornar agora");
  });
});

describe("passo inexistente da jornada (WizardEngine)", () => {
  it("usa a tela padrão, que volta ao início, sem o texto técnico em vermelho", () => {
    const engine = source("../features/financial-hub/components/shared/WizardEngine.tsx");
    expect(engine).not.toContain("text-destructive");
    expect(engine).not.toContain("não encontrado no manifesto");
    expect(engine).toMatch(/<ErrorCountdown[\s\S]*?detail=\{`passo \$\{currentStep\} não encontrado`\}[\s\S]*?fallbackUrl=\{ROOT_ROUTE\}/);
  });
});

describe("termos e consentimento", () => {
  it("termo que não veio: texto sem o nome do parceiro nem da API", () => {
    const consents = source("../features/financial-hub/components/layout/DynamicConsents.tsx");
    // Só os textos entre aspas (o que pode ir para a tela); comentário no código não conta
    expect(consents).not.toMatch(/"[^"\n]*(API de termos|FlowCredi)[^"\n]*"/);
    expect(consents).toContain('"O texto deste termo não está disponível no momento."');
  });
});

describe("limite de uso por IP (_shared/server.ts)", () => {
  const server = source("../../supabase/functions/_shared/server.ts");
  const limitBlock = server.slice(server.indexOf("if (!allowed)"), server.indexOf("status: 429") + 20);

  it("responde como indisponibilidade: mesmo código e mesma mensagem, sem falar em limite", () => {
    expect(limitBlock).toContain('code: "SERVICE_UNAVAILABLE"');
    expect(limitBlock).toContain('message: "Serviço indisponível no momento. Tente novamente em alguns instantes."');
    // Só o que vai na resposta (code e message); o nome da função de alerta não conta
    const response = (limitBlock.match(/(code|message): "[^"]*"/g) ?? []).join(" ");
    expect(response).not.toMatch(/RATE_LIMITED|requisi|limite|tentativas/i);
  });

  it("o resto não muda: status 429 e o alerta interno", () => {
    expect(limitBlock).toContain("status: 429");
    expect(limitBlock).toContain("alertRateLimitExceeded(");
  });

  it("nenhuma tela do cliente tem o texto antigo do limite", () => {
    for (const file of [
      "../routes/produtos.simulacoes.lazy.tsx",
      "../features/financial-hub/components/layout/FinancialHubLayout.tsx",
      "../features/financial-hub/components/shared/ErrorCountdown.tsx",
      "../features/financial-hub/components/shared/flowcredi/DetailSheet.tsx",
    ]) {
      expect(source(file)).not.toMatch(/Muitas requisi|RATE_LIMITED/);
    }
  });
});
