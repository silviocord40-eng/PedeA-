import { Platform } from 'react-native';

import { type Mesa, type Pedido, ROTULO_FORMA_RECEBIMENTO, resumoPagamento } from '@/lib/api';
import { formatarPreco } from '@/lib/formatar';

const escapar = (t: string) =>
  t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Preço com espaço comum (o Intl usa espaço especial, que algumas impressoras térmicas trocam por "?"). */
const preco = (centavos: number) => formatarPreco(centavos).replace(/\s/g, ' ');

const dataHora = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

const celular = (tel: string) => {
  const d = tel.replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
  return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : tel;
};

function tituloModo(p: Pedido) {
  if (p.modo === 'mesa') return `MESA${p.mesaNumero ? ` ${p.mesaNumero}` : ''}`;
  if (p.modo === 'retirada') return 'RETIRAR NA LOJA';
  if (p.modo === 'balcao') return 'BALCÃO';
  return 'DELIVERY';
}

/** Comanda do pedido em formato de cupom (bobina de 80 mm, mas também sai bem numa folha A4). */
export function comandaEmHtml(p: Pedido, loja: string | null | undefined, impressoPor?: string | null) {
  const itens = p.itens
    .map(
      (i) => `<div class="item">
      <div class="linha"><span><b>${i.quantidade}×</b> ${escapar(i.nome)}</span><span class="num">${i.brinde ? 'BRINDE' : preco(i.precoUnitarioCentavos * i.quantidade)}</span></div>
      ${i.adicionais ? `<div class="sub">+ ${escapar(i.adicionais)}</div>` : ''}
      ${i.observacao ? `<div class="sub obs-item">Obs.: ${escapar(i.observacao)}</div>` : ''}
    </div>`,
    )
    .join('');

  const cliente: string[] = [];
  if (p.nomeCliente) cliente.push(`Cliente: ${escapar(p.nomeCliente)}`);
  if (p.modo !== 'mesa' && p.telefoneCliente) cliente.push(`Celular: ${escapar(celular(p.telefoneCliente))}`);
  if (p.modo === 'mesa' && p.garcom) cliente.push(`Garçom: ${escapar(p.garcom.nome)}`);
  if (p.modo === 'delivery' && p.entregador) cliente.push(`Entregador: ${escapar(p.entregador.nome)}`);

  const pagamento =
    resumoPagamento(p) ?? (p.modo === 'mesa' ? 'A pagar na mesa (no caixa ou com o garçom)' : p.modo === 'balcao' ? 'A pagar no caixa' : null);

  return pagina(
    `Comanda #${escapar(p.numero)}${loja ? ` · ${escapar(loja)}` : ''}`,
    `  <div class="centro">
    ${loja ? `<div class="loja">${escapar(loja)}</div>` : ''}
    <div class="grande">${p.comanda ? `COMANDA ${p.comanda.numero}` : 'PEDIDO'}</div>
    <div>Pedido #${escapar(p.numero)}</div>
    <div class="modo">${escapar(tituloModo(p))}</div>
    <div>${dataHora(p.criadoEm)}</div>
  </div>
  ${cliente.length ? `<hr />${cliente.map((c) => `<div>${c}</div>`).join('')}` : ''}
  ${
    p.enderecoEntrega
      ? `<div><b>Entregar em:</b> ${escapar(p.enderecoEntrega)}${p.complementoEntrega ? ` · ${escapar(p.complementoEntrega)}` : ''}</div>`
      : ''
  }
  <hr />
  ${itens}
  ${p.observacao ? `<hr /><div class="obs">Obs.: ${escapar(p.observacao)}</div>` : ''}
  <hr />
  <div class="linha"><span>Subtotal</span><span class="num">${preco(p.subtotalCentavos)}</span></div>
  ${p.modo === 'delivery' ? `<div class="linha"><span>Entrega</span><span class="num">${p.taxaEntregaCentavos ? preco(p.taxaEntregaCentavos) : 'Grátis'}</span></div>` : ''}
  <div class="linha total"><span>TOTAL</span><span class="num">${preco(p.totalCentavos)}</span></div>
  ${pagamento ? `<hr /><div><b>${escapar(pagamento)}</b></div>` : ''}
  <hr />
  ${rodape(impressoPor)}`,
  );
}

/** Comanda da mesa: tudo o que a mesa consumiu na conta aberta, somado por item, com o total a pagar. */
export function comandaDaMesaEmHtml(
  mesa: Mesa,
  loja: string | null | undefined,
  impressoPor?: string | null,
  garcom?: string | null,
) {
  const conta = mesa.conta;
  const itens = (conta?.itens ?? [])
    .map(
      (i) => `<div class="item">
      <div class="linha"><span><b>${i.quantidade}×</b> ${escapar(i.nome)}</span><span class="num">${i.totalCentavos ? preco(i.totalCentavos) : 'BRINDE'}</span></div>
      ${i.adicionais ? `<div class="sub">+ ${escapar(i.adicionais)}</div>` : ''}
    </div>`,
    )
    .join('');
  const validos = (conta?.pedidos ?? []).filter((p) => p.status !== 'cancelado' && p.status !== 'recusado');
  const nomes = [...new Set(validos.map((p) => p.nomeCliente).filter(Boolean))] as string[];
  const forma = conta?.formaPreferida ? ROTULO_FORMA_RECEBIMENTO[conta.formaPreferida] : null;

  return pagina(
    `Comanda da mesa ${escapar(mesa.numero)}${loja ? ` · ${escapar(loja)}` : ''}`,
    `<div class="centro">
    ${loja ? `<div class="loja">${escapar(loja)}</div>` : ''}
    <div class="grande">MESA ${escapar(mesa.numero)}</div>
    <div class="modo">COMANDA DA MESA</div>
    ${conta ? `<div>Aberta em ${dataHora(conta.abertaEm)}</div>` : ''}
  </div>
  ${
    garcom || nomes.length || validos.length
      ? `<hr />${garcom ? `<div>Garçom: ${escapar(garcom)}</div>` : ''}${nomes.length ? `<div>Cliente: ${escapar(nomes.join(', '))}</div>` : ''}${validos.length ? `<div>Pedidos: ${validos.map((p) => `#${escapar(p.numero)}`).join(', ')}</div>` : ''}`
      : ''
  }
  <hr />
  ${itens || '<div>Nenhum item na conta.</div>'}
  <hr />
  <div class="linha total"><span>TOTAL</span><span class="num">${preco(conta?.totalCentavos ?? 0)}</span></div>
  ${forma ? `<hr /><div><b>O cliente vai pagar com ${escapar(forma)}</b></div>` : ''}
  <hr />
  ${rodape(impressoPor)}`,
  );
}

const rodape = (impressoPor?: string | null) =>
  `<div class="centro rodape">Impresso em ${dataHora(new Date().toISOString())}${impressoPor ? ` por ${escapar(impressoPor)}` : ''} · PedeAí</div>`;

/** Página de cupom (bobina de 80 mm, mas também sai bem numa folha A4), já pedindo para imprimir ao abrir. */
function pagina(titulo: string, corpo: string) {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${titulo}</title>
<style>
  @page { size: 80mm auto; margin: 4mm; }
  * { box-sizing: border-box; }
  body { font-family: 'Courier New', ui-monospace, monospace; color: #000; margin: 0 auto; max-width: 80mm; padding: 12px 8px; font-size: 13px; line-height: 1.35; }
  .centro { text-align: center; }
  .loja { font-weight: bold; font-size: 15px; }
  .grande { font-size: 20px; font-weight: bold; margin: 4px 0; }
  .modo { font-size: 16px; font-weight: bold; }
  hr { border: 0; border-top: 1px dashed #000; margin: 8px 0; }
  .linha { display: flex; justify-content: space-between; gap: 8px; }
  .num { white-space: nowrap; text-align: right; }
  .item { margin: 4px 0; }
  .sub { padding-left: 16px; font-size: 12px; }
  .obs-item, .obs { font-weight: bold; }
  .total { font-size: 16px; font-weight: bold; }
  .rodape { font-size: 11px; margin-top: 8px; }
  .acoes { text-align: center; margin-bottom: 12px; font-family: system-ui, sans-serif; }
  .acoes button { background: #EA580C; color: #fff; border: 0; border-radius: 8px; padding: 10px 18px; font-size: 15px; cursor: pointer; }
  .acoes p { color: #555; font-size: 12px; }
  @media print { .acoes { display: none; } body { padding: 0; max-width: none; } }
</style>
</head>
<body>
  <div class="acoes">
    <button type="button" onclick="window.print()">Imprimir</button>
    <p>Na janela de impressão, escolha a impressora (térmica ou comum) ou "Salvar como PDF".</p>
  </div>

  ${corpo}
  <script>window.addEventListener('load', function () { setTimeout(function () { window.print(); }, 300); });</script>
</body>
</html>`;
}

/** Abre a página numa aba nova, já com a janela de impressão. Devolve uma mensagem de erro quando não deu para abrir. */
function abrirParaImprimir(html: string): string | null {
  if (Platform.OS !== 'web') return 'Para imprimir, abra o PedeAí no navegador (computador ou celular).';
  const janela = window.open('', '_blank');
  if (!janela) return 'O navegador bloqueou a janela de impressão. Permita pop-ups para este site e tente de novo.';
  janela.document.open();
  janela.document.write(html);
  janela.document.close();
  return null;
}

/** Imprime a comanda de um pedido. Devolve uma mensagem de erro quando não deu para abrir. */
export function imprimirComanda(p: Pedido, loja: string | null | undefined, impressoPor?: string | null): string | null {
  return abrirParaImprimir(comandaEmHtml(p, loja, impressoPor));
}

/** Imprime a comanda da mesa (a conta aberta inteira). Devolve uma mensagem de erro quando não deu para abrir. */
export function imprimirComandaDaMesa(
  mesa: Mesa,
  loja: string | null | undefined,
  impressoPor?: string | null,
  garcom?: string | null,
): string | null {
  return abrirParaImprimir(comandaDaMesaEmHtml(mesa, loja, impressoPor, garcom));
}
