/**
 * @fileoverview Mancha cinza atrás das ilustrações dos produtos.
 * @path src/features/financial-hub/components/shared/ArtBlob.tsx
 * @description A home põe uma mancha cinza atrás das ilustrações; este componente leva a mesma mancha (a mesma forma, por
 * produto) para os outros lugares. No tema escuro ela também dá contraste: os traços pretos do desenho somem no fundo
 * quase preto. O tom dos dois temas fica só em `ART_BLOB_FILL`, usado também pela home. Para voltar ao cinza anterior do
 * tema escuro: `dark:fill-neutral-800`.
 *
 * Usado por: src/routes/produtos.simulacoes.lazy.tsx (quadros dos produtos), src/routes/sbxpay.lazy.tsx (página da Conta)
 * e os steps das jornadas.
 * O tom é usado também por src/routes/produtos.index.lazy.tsx.
 *
 * Histórico:
 * - 29/12/2026: forma da Conta SBX Pay, a mesma da home (v189).
 * - 29/12/2026: criação (v182).
 */

/** Cinza da mancha no tema claro e no escuro (home, página da Conta, quadros de Minhas simulações e steps). */
export const ART_BLOB_FILL = "fill-neutral-100 dark:fill-neutral-700";

/** Forma da mancha de cada ilustração: as mesmas da home. */
const SHAPES = {
  conta:
    "M43,-62.1C55.3,-53.4,64.8,-40.4,70.9,-25.6C77,-10.8,79.7,5.8,74.7,19.6C69.7,33.5,57,44.7,43.5,52.9C29.9,61.1,15,66.4,-1.3,68.2C-17.6,70,-35.1,68.3,-48.1,59.7C-61.1,51.1,-69.5,35.6,-73,19.1C-76.5,2.7,-75.1,-14.8,-67.7,-29C-60.3,-43.3,-46.8,-54.2,-32.8,-62.1C-18.8,-70,-9.4,-74.8,3.2,-79.2C15.8,-83.7,30.7,-87.8,43,-62.1Z",
  cartao:
    "M54.5,-73.4C69.3,-64,79.1,-46.8,82,-28.9C84.9,-11,80.9,7.6,73.8,24.1C66.7,40.7,56.5,55.3,42.4,63.4C28.2,71.5,10.1,73,-6.9,71.2C-23.9,69.5,-39.8,64.4,-51.9,54.7C-64,45.1,-72.3,31,-75.4,15.4C-78.4,-0.2,-76.3,-17.3,-68.8,-32.1C-61.2,-46.9,-48.3,-59.4,-33.5,-68.8C-18.7,-78.2,-2.1,-84.5,14.9,-82.1C32,-79.7,46.8,-76.1,54.5,-73.4Z",
  financiamentoveiculos:
    "M55.6,-68.8C70.6,-58.5,80.4,-40.4,82,-21.8C83.7,-3.3,77.3,15.7,68.4,32.7C59.5,49.7,48.2,64.7,32.9,71.5C17.6,78.3,-1.7,76.9,-19.7,71.2C-37.7,65.5,-54.3,55.5,-65.4,40.7C-76.5,25.9,-82,6.3,-79.8,-11.9C-77.5,-30,-67.4,-46.8,-52.9,-57.1C-38.3,-67.3,-19.1,-71.1,0.5,-71.7C20.1,-72.3,40.3,-69.7,55.6,-68.8Z",
  financiamentoimoveis:
    "M48.2,-64.1C61.4,-53.4,70.1,-37.2,73.1,-20.1C76.1,-3,73.4,15,65,30.3C56.6,45.6,42.5,58.3,26,65.6C9.6,72.9,-9.2,74.8,-27.1,69.5C-45,64.3,-62.1,51.8,-70.6,35.1C-79.1,18.4,-79.1,-2.6,-73.2,-20.9C-67.4,-39.1,-55.8,-54.6,-40.8,-64.7C-25.8,-74.8,-7.4,-79.5,10.1,-78.9C27.6,-78.3,45.2,-72.4,48.2,-64.1Z",
  carhomeequity:
    "M42.2,-61.7C55,-54.6,65.8,-42.6,71.7,-28.4C77.5,-14.2,78.3,2.2,74.5,17.4C70.7,32.6,62.3,46.5,49.9,55.9C37.5,65.3,21.1,70.2,4.4,70.9C-12.4,71.7,-29.4,68.3,-43.3,59.8C-57.2,51.3,-68,37.6,-72.7,21.9C-77.4,6.2,-76,-11.5,-68.8,-26.3C-61.6,-41.1,-48.5,-53.1,-34.4,-59.5C-20.2,-65.9,-5.1,-66.7,10.2,-66.3C25.5,-65.9,39.4,-68.8,42.2,-61.7Z",
  seguros:
    "M41,-57C53.7,-49,64.9,-37.1,70.9,-22.4C76.9,-7.7,77.7,9.8,72.9,25.1C68.1,40.4,57.7,53.4,44.1,62C30.5,70.7,13.7,74.9,-1.9,77.5C-17.5,80.1,-35.1,81.1,-48.5,73.1C-61.9,65.1,-71.2,48.1,-75.4,30.3C-79.6,12.5,-78.7,-6.1,-72.6,-21.8C-66.5,-37.5,-55.2,-50.2,-41.2,-57.8C-27.2,-65.4,-10.6,-67.9,3,-72C16.6,-76.1,28.3,-65,41,-57Z",
};

/** Ilustração que tem mancha (nome do arquivo em `public/assets/home`, sem o tamanho). */
export type ArtBlobName = keyof typeof SHAPES;

/**
 * Mancha centralizada no elemento pai, que precisa ser `relative`; a imagem, também `relative`, fica por cima.
 * É só decoração: fica fora do leitor de tela e não recebe clique.
 */
export function ArtBlob({ art, className = "h-[125%]" }: { art: ArtBlobName; className?: string }) {
  return (
    <svg
      viewBox="0 0 200 200"
      aria-hidden="true"
      className={`pointer-events-none absolute left-1/2 top-1/2 aspect-square -translate-x-1/2 -translate-y-1/2 ${ART_BLOB_FILL} ${className}`}
    >
      <path d={SHAPES[art]} transform="translate(100 100)" />
    </svg>
  );
}
