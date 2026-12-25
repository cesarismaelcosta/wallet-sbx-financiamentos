/**
 * @fileoverview Rota / (raiz do site) — leva para a home (HOME_ROUTE, /produtos)
 * @path src/routes/index.tsx
 *
 * Troca o endereço no histórico, sem somar uma página: o "Voltar" do navegador não prende o cliente num vai e volta.
 * O botão "Ir para o início" da página de erro (lib/error-page.ts) aponta para cá.
 *
 * Histórico:
 * - 25/12/2026: cabeçalho do arquivo (v114). Nada muda no funcionamento.
 */

import { createFileRoute, Navigate } from '@tanstack/react-router';
import { HOME_ROUTE } from '@/config/routes';

export const Route = createFileRoute('/')({
  component: IndexComponent,
});

function IndexComponent() {
  // O 'replace' é crucial aqui: ele substitui a rota atual no histórico.
  // Assim, se o usuário clicar em "Voltar" no sbXPAY, ele não cai num loop infinito.
  return <Navigate to={HOME_ROUTE} replace />;
}