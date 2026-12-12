import { Platform } from 'react-native';

import { type CaixaTurno, FORMAS_CONFERIDAS, ROTULO_FORMA_RECEBIMENTO } from '@/lib/api';
import { formatarPreco } from '@/lib/formatar';

const escapar = (t: string) =>
  t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const dataHora = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

const diferenca = (dif: number | null) =>
  dif === null ? '—' : dif === 0 ? 'ok' : dif > 0 ? `+${formatarPreco(dif)}` : `−${formatarPreco(-dif)}`;

/** Página do fechamento do caixa, pronta para imprimir, com as linhas de assinatura. */
export function fechamentoEmHtml(caixa: CaixaTurno, loja: string | null | undefined, impressoPor?: string | null) {
  const e = caixa.esperado;
  const total = caixa.diferenca?.totalCentavos ?? 0;
  const resultado =
    total === 0 ? 'Bateu' : total > 0 ? `Sobrou ${formatarPreco(total)}` : `Faltou ${formatarPreco(-total)}`;
  const linhas = FORMAS_CONFERIDAS.map((f) => {
    const contado = caixa.contado?.[f];
    return `<tr>
      <td>${escapar(ROTULO_FORMA_RECEBIMENTO[f])}</td>
      <td class="num">${formatarPreco(e?.[f] ?? 0)}</td>
      <td class="num">${contado == null ? 'não contado' : formatarPreco(contado)}</td>
      <td class="num">${diferenca(caixa.diferenca?.porForma[f] ?? null)}</td>
    </tr>`;
  }).join('');
  const extras = [
    `Fundo de troco: ${formatarPreco(caixa.valorInicialCentavos)}`,
    `Vendas: ${formatarPreco(e?.vendasCentavos ?? 0)} em ${e?.comandas ?? 0} ${e?.comandas === 1 ? 'comanda' : 'comandas'}`,
    e?.app ? `Pago pelo app (não passa pelo caixa): ${formatarPreco(e.app)}` : null,
    e?.naoInformada ? `Recebido sem forma informada: ${formatarPreco(e.naoInformada)}` : null,
    e?.trocoCentavos ? `Troco dado no turno: ${formatarPreco(e.trocoCentavos)}` : null,
  ]
    .filter(Boolean)
    .map((t) => `<li>${escapar(t!)}</li>`)
    .join('');
  const operador = caixa.fechadoPorNome ?? caixa.abertoPorNome ?? '';

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Fechamento do caixa${loja ? ` · ${escapar(loja)}` : ''}</title>
<style>
  @page { size: A4; margin: 16mm; }
  * { box-sizing: border-box; }
  body { font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; color: #111; margin: 0 auto; max-width: 720px; padding: 24px; font-size: 14px; }
  h1 { font-size: 22px; margin: 0; }
  .loja { color: #EA580C; font-weight: bold; font-size: 16px; margin: 0 0 4px; }
  .info { color: #444; margin: 2px 0; }
  .resultado { font-size: 18px; font-weight: bold; margin: 16px 0 8px; }
  table { width: 100%; border-collapse: collapse; margin: 8px 0 12px; }
  th, td { border-bottom: 1px solid #ccc; padding: 6px 4px; text-align: left; }
  th { font-size: 12px; color: #555; text-transform: uppercase; }
  .num { text-align: right; white-space: nowrap; }
  ul { margin: 4px 0 12px; padding-left: 18px; color: #333; }
  .obs { border: 1px solid #ccc; border-radius: 6px; padding: 8px; margin: 8px 0; }
  .assinaturas { display: flex; gap: 32px; margin-top: 64px; break-inside: avoid; }
  .assinatura { flex: 1; text-align: center; }
  .assinatura .traco { border-top: 1px solid #111; margin-bottom: 4px; }
  .assinatura .nome { font-weight: bold; min-height: 18px; }
  .assinatura .cargo { color: #555; font-size: 12px; }
  .rodape { color: #777; font-size: 11px; margin-top: 32px; text-align: center; }
  .acoes { text-align: center; margin-bottom: 16px; }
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
  ${loja ? `<p class="loja">${escapar(loja)}</p>` : ''}
  <h1>Fechamento do caixa</h1>
  <p class="info">Aberto em ${dataHora(caixa.abertoEm)}${caixa.abertoPorNome ? ` por ${escapar(caixa.abertoPorNome)}` : ''}</p>
  <p class="info">Fechado em ${caixa.fechadoEm ? dataHora(caixa.fechadoEm) : '—'}${caixa.fechadoPorNome ? ` por ${escapar(caixa.fechadoPorNome)}` : ''}</p>
  <p class="resultado">Resultado: ${escapar(resultado)}</p>
  <table>
    <thead><tr><th>Forma</th><th class="num">Esperado</th><th class="num">Contado</th><th class="num">Diferença</th></tr></thead>
    <tbody>${linhas}</tbody>
  </table>
  <ul>${extras}</ul>
  ${caixa.observacao ? `<div class="obs"><strong>Observação:</strong> ${escapar(caixa.observacao)}</div>` : ''}
  <div class="assinaturas">
    <div class="assinatura">
      <div class="traco"></div>
      <div class="nome">${escapar(operador)}</div>
      <div class="cargo">Operador(a) de caixa</div>
    </div>
    <div class="assinatura">
      <div class="traco"></div>
      <div class="nome"></div>
      <div class="cargo">Dono(a) ou gerente</div>
    </div>
  </div>
  <p class="rodape">Impresso em ${dataHora(new Date().toISOString())}${impressoPor ? ` por ${escapar(impressoPor)}` : ''} · PedeAí</p>
  <script>window.addEventListener('load', function () { setTimeout(function () { window.print(); }, 300); });</script>
</body>
</html>`;
}

/**
 * Abre o fechamento numa aba nova, já com a janela de impressão (que também salva em PDF).
 * Devolve uma mensagem de erro quando não deu para abrir.
 */
export function imprimirFechamento(
  caixa: CaixaTurno,
  loja: string | null | undefined,
  impressoPor?: string | null,
): string | null {
  if (Platform.OS !== 'web') return 'Para imprimir, abra o PedeAí no navegador (computador ou celular).';
  const janela = window.open('', '_blank');
  if (!janela) return 'O navegador bloqueou a janela de impressão. Permita pop-ups para este site e tente de novo.';
  janela.document.open();
  janela.document.write(fechamentoEmHtml(caixa, loja, impressoPor));
  janela.document.close();
  return null;
}
