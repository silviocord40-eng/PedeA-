import PDFDocument from 'pdfkit';
import { formatarPreco } from '@pedeai/shared';

/** O que vai no cardápio impresso: a loja e os itens disponíveis, por categoria. */
export interface CardapioParaImprimir {
  restaurante: {
    nome: string;
    endereco: string;
    cidade?: string | null;
    uf?: string | null;
    descricao: string | null;
    logoUrl: string | null;
    contatoWhatsapp?: string | null;
  };
  secoes: {
    nome: string;
    itens: {
      nome: string;
      descricao: string | null;
      precoCentavos: number;
      grupos: { nome: string; adicionais: { nome: string; precoCentavos: number }[] }[];
    }[];
  }[];
}

/** Preço com espaço comum (o Intl usa espaço especial, que algumas impressoras trocam por "?"). */
const preco = (centavos: number) => formatarPreco(centavos).replace(/\s/g, ' ');

const local = (r: CardapioParaImprimir['restaurante']) =>
  [r.endereco, [r.cidade, r.uf].filter(Boolean).join(' - ')].filter(Boolean).join(' · ');

/** Opções do item numa linha só: "Ponto: mal passado, ao ponto · Extras: bacon (+ R$ 4,00)". */
const textoOpcoes = (item: CardapioParaImprimir['secoes'][number]['itens'][number]) =>
  item.grupos
    .filter((g) => g.adicionais.length)
    .map(
      (g) =>
        `${g.nome}: ${g.adicionais
          .map((a) => (a.precoCentavos ? `${a.nome} (+ ${preco(a.precoCentavos)})` : a.nome))
          .join(', ')}`,
    )
    .join(' · ');

/** Nome do arquivo: "cardapio-moqueca-da-praia.pdf". */
export function nomeDoArquivo(nome: string): string {
  const base = nome
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `cardapio-${base || 'restaurante'}.pdf`;
}

/** Cardápio em PDF (A4), pronto para baixar e imprimir. */
export function cardapioEmPdf(dados: CardapioParaImprimir): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: 48, bottom: 48, left: 52, right: 52 },
    info: { Title: `Cardápio · ${dados.restaurante.nome}`, Author: dados.restaurante.nome },
  });
  const partes: Buffer[] = [];
  doc.on('data', (b: Buffer) => partes.push(b));
  const pronto = new Promise<Buffer>((ok, falha) => {
    doc.on('end', () => ok(Buffer.concat(partes)));
    doc.on('error', falha);
  });

  const largura = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const esquerda = doc.page.margins.left;
  const laranja = '#EA580C';
  const cinza = '#555555';

  doc.font('Helvetica-Bold').fontSize(26).fillColor('#111111').text(dados.restaurante.nome, { align: 'center' });
  doc.font('Helvetica').fontSize(10).fillColor(cinza).text(local(dados.restaurante), { align: 'center' });
  if (dados.restaurante.descricao) {
    doc.moveDown(0.4).fontSize(11).text(dados.restaurante.descricao, { align: 'center' });
  }
  doc.moveDown(0.6).font('Helvetica-Bold').fontSize(14).fillColor(laranja).text('CARDÁPIO', { align: 'center' });
  doc.moveDown(0.8);

  if (dados.secoes.length === 0) {
    doc.font('Helvetica').fontSize(12).fillColor(cinza).text('O cardápio ainda não tem itens disponíveis.');
  }

  const fimDaPagina = () => doc.page.height - doc.page.margins.bottom;
  for (const secao of dados.secoes) {
    // Título da categoria não fica sozinho no fim da página.
    if (doc.y + 70 > fimDaPagina()) doc.addPage();
    doc.font('Helvetica-Bold').fontSize(16).fillColor(laranja).text(secao.nome.toUpperCase(), esquerda, doc.y);
    const yLinha = doc.y + 2;
    doc.moveTo(esquerda, yLinha).lineTo(esquerda + largura, yLinha).lineWidth(1).strokeColor(laranja).stroke();
    doc.y = yLinha + 8;

    for (const item of secao.itens) {
      const opcoes = textoOpcoes(item);
      const larguraNome = largura - 90;
      doc.font('Helvetica-Bold').fontSize(12);
      let altura = doc.heightOfString(item.nome, { width: larguraNome });
      doc.font('Helvetica').fontSize(10);
      if (item.descricao) altura += doc.heightOfString(item.descricao, { width: larguraNome });
      doc.fontSize(9);
      if (opcoes) altura += doc.heightOfString(opcoes, { width: larguraNome });
      if (doc.y + altura + 10 > fimDaPagina()) doc.addPage();

      const topo = doc.y;
      doc
        .font('Helvetica-Bold')
        .fontSize(12)
        .fillColor('#111111')
        .text(preco(item.precoCentavos), esquerda + largura - 90, topo, { width: 90, align: 'right' });
      doc.font('Helvetica-Bold').fontSize(12).text(item.nome, esquerda, topo, { width: larguraNome });
      if (item.descricao) {
        doc.font('Helvetica').fontSize(10).fillColor(cinza).text(item.descricao, { width: larguraNome });
      }
      if (opcoes) {
        doc.font('Helvetica-Oblique').fontSize(9).fillColor(cinza).text(opcoes, { width: larguraNome });
      }
      doc.y += 8;
    }
    doc.y += 10;
  }

  doc.end();
  return pronto;
}

const escapar = (t: string) =>
  t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/**
 * Página do cardápio pronta para imprimir: abre já com a janela de impressão do navegador
 * (onde também dá para escolher "Salvar como PDF"). `base` leva às imagens da API (logomarca).
 */
export function cardapioEmHtml(dados: CardapioParaImprimir, base: string): string {
  const r = dados.restaurante;
  const secoes = dados.secoes
    .map(
      (s) => `
    <section>
      <h2>${escapar(s.nome)}</h2>
      ${s.itens
        .map((i) => {
          const opcoes = textoOpcoes(i);
          return `
      <div class="item">
        <div class="linha"><span class="nome">${escapar(i.nome)}</span><span class="pontos"></span><span class="preco">${escapar(preco(i.precoCentavos))}</span></div>
        ${i.descricao ? `<p class="descricao">${escapar(i.descricao)}</p>` : ''}
        ${opcoes ? `<p class="opcoes">${escapar(opcoes)}</p>` : ''}
      </div>`;
        })
        .join('')}
    </section>`,
    )
    .join('');
  const logo = r.logoUrl?.startsWith('/imagens/') ? `<img class="logo" src="${base}${escapar(r.logoUrl.slice(1))}" alt="" />` : '';
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Cardápio · ${escapar(r.nome)}</title>
<style>
  @page { size: A4; margin: 16mm; }
  * { box-sizing: border-box; }
  body { font-family: Georgia, 'Times New Roman', serif; color: #111; margin: 0 auto; max-width: 780px; padding: 24px; }
  header { text-align: center; margin-bottom: 24px; }
  .logo { max-height: 90px; max-width: 200px; object-fit: contain; }
  h1 { font-size: 32px; margin: 8px 0 4px; }
  .local, .sobre { color: #555; font-size: 14px; margin: 4px 0; }
  .titulo { color: #EA580C; letter-spacing: 4px; font-weight: bold; margin-top: 12px; }
  section { margin-bottom: 20px; }
  h2 { color: #EA580C; text-transform: uppercase; font-size: 18px; border-bottom: 1.5px solid #EA580C; padding-bottom: 4px; break-after: avoid; }
  .item { margin: 10px 0; break-inside: avoid; }
  .linha { display: flex; align-items: baseline; gap: 6px; font-weight: bold; font-size: 16px; }
  .pontos { flex: 1; border-bottom: 1px dotted #999; }
  .descricao { margin: 2px 0 0; color: #555; font-size: 13px; }
  .opcoes { margin: 2px 0 0; color: #777; font-size: 12px; font-style: italic; }
  .acoes { text-align: center; margin-bottom: 16px; font-family: system-ui, sans-serif; }
  .acoes button { background: #EA580C; color: #fff; border: 0; border-radius: 8px; padding: 10px 18px; font-size: 15px; cursor: pointer; }
  .acoes p { color: #555; font-size: 13px; }
  @media print { .acoes { display: none; } body { padding: 0; } }
</style>
</head>
<body>
  <div class="acoes">
    <button type="button" onclick="window.print()">Imprimir</button>
    <p>Na janela de impressão, escolha a impressora ou "Salvar como PDF".</p>
  </div>
  <header>
    ${logo}
    <h1>${escapar(r.nome)}</h1>
    <p class="local">${escapar(local(r))}</p>
    ${r.descricao ? `<p class="sobre">${escapar(r.descricao)}</p>` : ''}
    <p class="titulo">CARDÁPIO</p>
  </header>
  ${secoes || '<p class="descricao">O cardápio ainda não tem itens disponíveis.</p>'}
  <script>window.addEventListener('load', function () { setTimeout(function () { window.print(); }, 300); });</script>
</body>
</html>`;
}
