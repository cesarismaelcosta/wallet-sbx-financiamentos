/**
 * @fileoverview useSafeCall — chamada ao servidor com "carregando" e sessão vencida tratados num lugar só
 * @path src/features/financial-hub/core/hooks/useSafeCall.ts
 *
 * Com a sessão vencida, leva ao login devolvido pelo servidor, sempre dentro do nosso site: usa só o caminho do endereço.
 * A chamada fica parada, para a tela não mostrar erro enquanto a página troca. Os outros erros voltam para a etapa.
 *
 * Usado por: etapas de simulação e envio das jornadas (cartão, imóveis, veículos, Home Equity, Car Equity e parceiros),
 * Seguro Auto e o detalhe da oferta da FlowCredi (DetailSheet).
 *
 * Histórico:
 * - 25/12/2026: destino do login passa por `appPath`: nunca sai do nosso site (v118).
 * - 25/12/2026: cabeçalho do arquivo (v114). Nada muda no funcionamento.
 */

import { useState } from 'react';
import { appPath } from '@/config/routes';

/**
 * Hook Wrapper: Centraliza o tratamento de erros (Redirecionamento, Loading, etc.)
 * Evita repetição de lógica em todos os componentes.
 */
export function useSafeCall() {
  const [loading, setLoading] = useState(false);

  const execute = async <T,>(apiCall: () => Promise<T>): Promise<T> => {
    setLoading(true);
    try {
      // Executa a função que foi passada como argumento
      return await apiCall();
    } catch (err: unknown) {
      const error = err as { code?: string; fallback_url?: string } | null;
      // LÓGICA CENTRALIZADA: 
      // Se for erro de sessão, redireciona e para a execução aqui.
      if (error?.code === 'SESSION_EXPIRED' || error?.code === 'UNAUTHORIZED') {
        if (error.fallback_url) {
          window.location.href = appPath(error.fallback_url);
          return new Promise<T>(() => {}); // Retorna uma promise pendente para congelar o fluxo
        }
      }
      
      // Se não for erro de sessão (ex: erro de negócio, CPF inválido),
      // relança o erro para que o componente (Step1, Nav, etc) saiba o que fazer.
      throw err;
    } finally {
      setLoading(false);
    }
  };

  return { execute, loading };
}