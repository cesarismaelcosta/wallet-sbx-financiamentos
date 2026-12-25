/**
 * @fileoverview Logo de banco: gera as duas versões (tela e e-mail) a partir de uma imagem
 * @path src/lib/bank-logo.ts
 *
 * Padrão do bucket `logos` (minúsculas, sem acento, "_" no lugar do espaço):
 *   <banco>_400_400.png  400x400, telas; é o endereço gravado em financial_institutions.logo_url
 *   <banco>_email_96.png 96x96, e-mails; o e-mail troca o final do nome para achar este arquivo
 *     (supabase/functions/financial-gateway/flowcredi-notifications.ts)
 * A cor de fundo vai até a beirada nas duas. Tela: arquivo quadrado, quem arredonda o canto é o CSS. E-mail: o canto já
 * vai arredondado no arquivo, com fundo transparente e o logo menor, porque há programa de e-mail que ignora o CSS.
 *
 * [LIMPEZA] ao abrir a imagem (cleanImage): canto arredondado branco ou transparente é preenchido com a cor vizinha,
 * inclusive em degradê (ex.: o arquivo antigo do Inter), e o filete claro na beirada é cortado. Quando a beirada é lisa,
 * a borda continua a própria imagem (`extend`); escolher uma cor de fundo troca isso pela cor.
 *
 * [SEGURANÇA]: a imagem é redesenhada num canvas, então o arquivo original nunca é enviado. SVG não é aceito.
 * O banco confere de novo quem envia e o nome do arquivo (can_write_bank_logo e as políticas do bucket).
 *
 * Usado por src/components/backoffice/BankLogoEditor.tsx e src/routes/backoffice.financial-institutions.lazy.tsx.
 *
 * Histórico:
 * - 25/12/2026: comentários nas funções que não tinham (v106). Nada muda na tela.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

export const LOGO_BUCKET = "logos";
export const LOGO_VARIANTS = {
  screen: { size: 400, radius: 0, suffix: "_400_400.png", label: "Tela", dimensions: "400×400" },
  /** radius: 27 de 96, o mesmo canto dos arquivos de e-mail que já estavam no bucket. */
  email: { size: 96, radius: 27, suffix: "_email_96.png", label: "E-mail", dimensions: "96×96" },
} as const;
export type LogoVariant = keyof typeof LOGO_VARIANTS;
export const LOGO_VARIANT_KEYS = Object.keys(LOGO_VARIANTS) as LogoVariant[];

export const LOGO_ACCEPT = ["image/png", "image/jpeg", "image/webp"];
const MAX_INPUT_BYTES = 5 * 1024 * 1024;
const MAX_INPUT_SIDE = 6000;
const MAX_OUTPUT_BYTES = 1024 * 1024;

/** Ajuste de uma versão. Borda e posição em % do lado do quadrado; tamanho em % do espaço dentro da borda. */
export type LogoAdjust = { size: number; border: number; x: number; y: number };
export type LogoDraft = {
  /** Imagem já limpa. */
  image: HTMLCanvasElement;
  background: string;
  /** true = a borda continua a beirada da imagem; false = a borda é a cor de fundo. */
  extend: boolean;
  /** Fundo sugerido ao abrir a imagem (para "Desfazer ajustes"). */
  suggested: { background: string; extend: boolean };
  adjust: Record<LogoVariant, LogoAdjust>;
};

/** Nome do banco → começo do nome do arquivo ("Banco do Brasil" → "banco_do_brasil"). */
export function logoSlug(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .slice(0, 60)
    .replace(/^_+|_+$/g, "");
}

/** Começo do nome do arquivo de uma logo já cadastrada. Fora do padrão → null. */
export function slugOfUrl(url: string | null | undefined): string | null {
  return String(url ?? "").match(/\/logos\/([a-z0-9_]+)_400_400\.png$/)?.[1] ?? null;
}

/** Endereço da versão de e-mail a partir do endereço da tela. */
export const emailLogoUrl = (url: string) => url.replace(/_400_400\.png$/, LOGO_VARIANTS.email.suffix);

/**
 * Abre uma imagem a partir do endereço e espera carregar; se não abrir, lança o texto do erro.
 * `anonymous` é para imagem que já está no bucket (outro domínio): sem isso, o navegador não deixa ler os pixels nem
 * gerar o arquivo. O arquivo escolhido no computador não precisa.
 */
function loadImage(src: string, anonymous = false): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    if (anonymous) image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Não foi possível abrir a imagem."));
    image.src = src;
  });
}

type Rgba = [number, number, number, number];
const WORK_SIDE = 1200;
/** Um canal de cor (0 a 255) em dois dígitos hexadecimais: 10 → "0a". Monta a cor de fundo no formato #rrggbb. */
const hex = (value: number) => Math.round(value).toString(16).padStart(2, "0");
/**
 * Diferença entre duas cores, de 0 (iguais) a 255: vale o canal que mais mudou (vermelho, verde, azul ou transparência).
 * Serve para achar o filete claro da beirada e para saber se a beirada é lisa.
 */
const distance = (a: Rgba, b: Rgba) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
/** Valor do meio da lista em ordem crescente. Usada no lugar da média porque poucos valores fora do comum não a alteram. */
const median = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1];
/**
 * Cor predominante de um contorno: o valor do meio de cada canal. Alguns pixels de desenho encostados na beirada não
 * mudam o resultado.
 */
const medianColor = (colors: Rgba[]) => [0, 1, 2, 3].map((i) => median(colors.map((c) => c[i]))) as Rgba;

/** Cores de um contorno da imagem, a `inset` pixels da beirada, em volta toda. */
function ringColors({ data, width, height }: ImageData, inset: number): Rgba[] {
  const at = (x: number, y: number) => [...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)] as Rgba;
  const ring: Rgba[] = [];
  for (let x = inset; x < width - inset; x++) ring.push(at(x, inset));
  for (let y = inset; y < height - inset; y++) ring.push(at(width - 1 - inset, y));
  for (let x = width - 1 - inset; x >= inset; x--) ring.push(at(x, height - 1 - inset));
  for (let y = height - 1 - inset; y >= inset; y--) ring.push(at(inset, y));
  return ring;
}

/**
 * Canto arredondado branco/transparente em imagem de fundo colorido: troca esses pixels pela cor da imagem mais
 * próxima na direção do centro (mantém o degradê). Não mexe em logo sobre fundo branco ou transparente.
 */
function fillRoundedCorners(pixels: ImageData): boolean {
  const { data, width, height } = pixels;
  const at = (i: number) => [data[i * 4], data[i * 4 + 1], data[i * 4 + 2], data[i * 4 + 3]] as Rgba;
  const inset = Math.round(Math.min(width, height) * 0.05);
  const edge = medianColor(ringColors(pixels, inset));
  const corners = [0, width - 1, (height - 1) * width, height * width - 1];
  const isBlank = (c: Rgba) => c[3] < 60 || Math.min(c[0], c[1], c[2]) > 225;
  if (edge[3] < 250 || isBlank(edge) || corners.some((i) => !isBlank(at(i)))) return false;

  // Área em branco ligada aos cantos
  const mask = new Uint8Array(width * height);
  const stack = [...corners];
  corners.forEach((i) => { mask[i] = 1; });
  let area = 0;
  while (stack.length) {
    const i = stack.pop() as number;
    area += 1;
    const x = i % width;
    for (const n of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
      if (n >= 0 && n < mask.length && !mask[n] && isBlank(at(n))) { mask[n] = 1; stack.push(n); }
    }
  }
  if (area > mask.length * 0.2) return false; // grande demais para ser só canto

  // Folga para pegar a transição entre o branco e a cor
  const grow = Math.max(2, Math.round(Math.min(width, height) * 0.015));
  const blank = (x: number, y: number) => {
    for (const [dx, dy] of [[0, 0], [grow, 0], [-grow, 0], [0, grow], [0, -grow], [grow, grow], [-grow, grow], [grow, -grow], [-grow, -grow]]) {
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < width && ny < height && mask[ny * width + nx]) return true;
    }
    return x < grow || y < grow || x >= width - grow || y >= height - grow;
  };
  const source = new Uint8ClampedArray(data);
  const cx = width / 2, cy = height / 2;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!blank(x, y)) continue;
      const steps = Math.max(Math.abs(cx - x), Math.abs(cy - y));
      let nx = x, ny = y;
      for (let k = 1; k < steps && blank(nx, ny); k++) {
        nx = Math.round(x + ((cx - x) * k) / steps);
        ny = Math.round(y + ((cy - y) * k) / steps);
      }
      data.set(source.subarray((ny * width + nx) * 4, (ny * width + nx) * 4 + 4), (y * width + x) * 4);
    }
  }
  return true;
}

/** Limpa a imagem e descobre a cor e o tipo da beirada. */
function cleanImage(image: HTMLImageElement): Pick<LogoDraft, "image" | "background" | "extend"> {
  const scale = Math.min(1, WORK_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = Math.max(1, Math.round(image.naturalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Não foi possível abrir a imagem.");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, 0, 0, width, height);
  if (Math.min(width, height) < 16) return { image: canvas, background: "#ffffff", extend: false };

  let pixels = ctx.getImageData(0, 0, width, height);
  if (fillRoundedCorners(pixels)) {
    ctx.putImageData(pixels, 0, 0);
  } else {
    // Filete claro ou meio transparente só na beirada: corta cerca de 1% de cada lado
    const cut = Math.max(2, Math.round(Math.min(width, height) * 0.01));
    const inner = medianColor(ringColors(pixels, cut));
    const isDirty = ringColors(pixels, 0).filter((c) => distance(c, inner) > 12).length > (width + height) * 0.1;
    if (inner[3] > 250 && isDirty) {
      const clean = ctx.getImageData(cut, cut, width - cut * 2, height - cut * 2);
      canvas.width = clean.width;
      canvas.height = clean.height;
      ctx.putImageData(clean, 0, 0);
      pixels = clean;
    }
  }

  const ring = ringColors(pixels, 0);
  const color = medianColor(ring);
  if (color[3] < 200) return { image: canvas, background: "#ffffff", extend: false };
  // Beirada lisa (cor única ou degradê, sem desenho encostado): a borda pode continuar a imagem
  const extend = ring.every((c, i) => c[3] > 250 && distance(c, ring[(i + 4) % ring.length]) < 24);
  return { image: canvas, background: `#${hex(color[0])}${hex(color[1])}${hex(color[2])}`, extend };
}

/** Ajuste sugerido: imagem já quadrada vai até a beirada na tela; no e-mail o desenho fica com cerca de metade do lado. */
export function suggestedAdjust(image: HTMLCanvasElement): Record<LogoVariant, LogoAdjust> {
  const ratio = image.width / image.height;
  const square = ratio > 0.95 && ratio < 1.05;
  return {
    screen: { size: 100, border: square ? 0 : 10, x: 0, y: 0 },
    email: { size: 100, border: square ? 17 : 23, x: 0, y: 0 },
  };
}

/**
 * Transforma a imagem aberta no rascunho do editor: limpa (cleanImage), sugere fundo, tamanho e borda, e guarda o fundo
 * sugerido para o "Desfazer ajustes". Usada pelo arquivo escolhido e pela logo já cadastrada.
 */
function toDraft(source: HTMLImageElement): LogoDraft {
  const clean = cleanImage(source);
  return { ...clean, suggested: { background: clean.background, extend: clean.extend }, adjust: suggestedAdjust(clean.image) };
}

/** Lê o arquivo escolhido. Lança com o texto do erro. */
export async function draftFromFile(file: File): Promise<LogoDraft> {
  if (!LOGO_ACCEPT.includes(file.type)) throw new Error("Use uma imagem PNG, JPG ou WebP.");
  if (file.size > MAX_INPUT_BYTES) throw new Error("A imagem passa de 5 MB.");
  const url = URL.createObjectURL(file);
  try {
    const image = await loadImage(url);
    if (!image.naturalWidth || Math.max(image.naturalWidth, image.naturalHeight) > MAX_INPUT_SIDE) {
      throw new Error("A imagem passa de 6000 pixels de lado.");
    }
    return toDraft(image);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Parte da logo já cadastrada (ex.: para criar a versão de e-mail que falta). */
export async function draftFromUrl(url: string): Promise<LogoDraft> {
  return toDraft(await loadImage(`${url}?v=${Date.now()}`, true));
}

/** Desenha uma versão no canvas: o mesmo desenho serve para a prévia e para o arquivo enviado. */
export function drawLogo(canvas: HTMLCanvasElement, draft: LogoDraft, variant: LogoVariant): void {
  const { size: side, radius } = LOGO_VARIANTS[variant];
  const { size, border, x, y } = draft.adjust[variant];
  canvas.width = canvas.height = side;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  if (radius > 0) {
    ctx.beginPath();
    ctx.roundRect(0, 0, side, side, radius);
    ctx.clip();
  }
  ctx.fillStyle = draft.background;
  ctx.fillRect(0, 0, side, side);

  const margin = (side * border) / 100;
  const inner = side - margin * 2;
  const { image, extend } = draft;
  const scale = (Math.min(inner / image.width, inner / image.height) * size) / 100;
  const width = Math.round(image.width * scale);
  const height = Math.round(image.height * scale);
  const left = Math.round((side - width) / 2 + (side * x) / 100);
  const top = Math.round((side - height) / 2 + (side * y) / 100);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  if (extend) {
    // Estica a primeira e a última linha/coluna da imagem até a beirada do quadrado
    const [w, h] = [image.width, image.height];
    const [right, bottom] = [left + width, top + height];
    const bands: [number, number, number, number, number, number, number, number][] = [
      [0, 0, 1, 1, 0, 0, left, top], [0, 0, w, 1, left, 0, width, top], [w - 1, 0, 1, 1, right, 0, side - right, top],
      [0, 0, 1, h, 0, top, left, height], [w - 1, 0, 1, h, right, top, side - right, height],
      [0, h - 1, 1, 1, 0, bottom, left, side - bottom], [0, h - 1, w, 1, left, bottom, width, side - bottom],
      [w - 1, h - 1, 1, 1, right, bottom, side - right, side - bottom],
    ];
    for (const band of bands) if (band[6] > 0 && band[7] > 0) ctx.drawImage(image, ...band);
  } else {
    ctx.beginPath();
    ctx.rect(margin, margin, inner, inner); // o logo não invade a borda
    ctx.clip();
  }
  ctx.drawImage(image, left, top, width, height);
}

/** Desfaz os ajustes da pessoa: volta ao que foi sugerido ao abrir a imagem. */
export const resetDraft = (draft: LogoDraft): LogoDraft => ({ ...draft, ...draft.suggested, adjust: suggestedAdjust(draft.image) });

/** Arquivo PNG de uma versão, pronto para o bucket. */
export async function renderLogo(draft: LogoDraft, variant: LogoVariant): Promise<Blob> {
  const canvas = document.createElement("canvas");
  drawLogo(canvas, draft, variant);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Não foi possível gerar a imagem.");
  if (blob.size > MAX_OUTPUT_BYTES) throw new Error("A imagem gerada passa de 1 MB. Use uma imagem mais simples.");
  return blob;
}
