import { BadRequestException, ConflictException, Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { normalizarCpfCnpj, normalizarTelefone } from '@pedeai/shared';
import { eq } from 'drizzle-orm';
import { DB, type Db } from '../db/db.js';
import { restaurantes } from '../db/schema.js';
import { formasDaLoja, podeReceberOnline } from '../pagamentos/formas-da-loja.js';
import { ErroGateway, GatewayPagamento, TIPOS_EMPRESA, type TipoEmpresa } from '../pagamentos/gateway.js';

/** Formulário "Receber pelo app": abre a conta de recebimento do restaurante no gateway. */
export interface FormularioRecebimento {
  email: string;
  /** Vazio = o CNPJ do cadastro do restaurante. */
  cpfCnpj?: string;
  /** Vazio = o celular do cadastro do restaurante. */
  celular?: string;
  faturamentoMensalCentavos: number;
  cep: string;
  endereco: string;
  numero: string;
  complemento?: string;
  bairro: string;
  /** Obrigatório para CPF: AAAA-MM-DD. */
  nascimento?: string;
  /** Obrigatório para CNPJ. */
  tipoEmpresa?: string;
}

/**
 * Conta de recebimento do restaurante: para onde vai o dinheiro dos pedidos pagos pelo app (Pix e cartão).
 * O PedeAí abre uma subconta no gateway; o gateway manda um e-mail para o restaurante ativar a conta,
 * enviar os documentos e cadastrar a conta bancária para onde o dinheiro é transferido.
 */
@Injectable()
export class RecebimentoService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly gateway: GatewayPagamento,
  ) {}

  async situacao(restauranteId: string) {
    const r = await this.buscar(restauranteId);
    return {
      /** Já recebe pagamentos pelo app. */
      ativo: !!r.contaGatewayId,
      gateway: this.gateway.nome,
      /** false = pagamentos simulados: o app aceita Pix e cartão de teste mesmo sem conta. */
      exigeConta: this.gateway.exigeContaRecebedor,
      contaId: r.contaGatewayId,
      email: r.contaGatewayEmail,
      conectadaEm: r.contaGatewayCriadaEm,
      /** Como o cliente pode pagar hoje: { online, naEntrega }. */
      formas: formasDaLoja(r, this.gateway),
    };
  }

  /** O dono liga e desliga as formas de receber; pelo menos uma fica ligada. */
  async escolherFormas(restauranteId: string, escolha: { online?: boolean; naEntrega?: boolean }) {
    const r = await this.buscar(restauranteId);
    const atuais = formasDaLoja(r, this.gateway);
    const online = escolha.online ?? atuais.online;
    const naEntrega = escolha.naEntrega ?? atuais.naEntrega;
    if (online && !podeReceberOnline(r, this.gateway))
      throw new ConflictException('Abra a conta de recebimento para ligar o pagamento pelo app.');
    if (!online && !naEntrega) throw new BadRequestException('Deixe pelo menos uma forma de pagamento ligada.');
    await this.db
      .update(restaurantes)
      .set({ recebeOnline: online, recebeNaEntrega: naEntrega })
      .where(eq(restaurantes.id, restauranteId));
    return this.situacao(restauranteId);
  }

  async abrirConta(restauranteId: string, f: FormularioRecebimento) {
    const r = await this.buscar(restauranteId);
    if (r.contaGatewayId) throw new ConflictException('Este restaurante já tem conta de recebimento.');

    const email = f.email.toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BadRequestException('E-mail inválido.');
    const cpfCnpj = normalizarCpfCnpj(f.cpfCnpj ?? r.cnpj);
    if (!cpfCnpj) throw new BadRequestException('CPF ou CNPJ inválido.');
    const celular = normalizarTelefone(f.celular ?? r.telefone);
    if (!celular) throw new BadRequestException('Celular inválido.');
    const cep = f.cep.replace(/\D/g, '');
    if (cep.length !== 8) throw new BadRequestException('CEP inválido.');
    if (f.faturamentoMensalCentavos < 100) throw new BadRequestException('Informe o faturamento mensal aproximado.');

    const pessoaFisica = cpfCnpj.length === 11;
    let nascimento: string | null = null;
    let tipoEmpresa: TipoEmpresa | null = null;
    if (pessoaFisica) {
      if (!f.nascimento || !/^\d{4}-\d{2}-\d{2}$/.test(f.nascimento) || Number.isNaN(Date.parse(f.nascimento)))
        throw new BadRequestException('Informe a data de nascimento (AAAA-MM-DD).');
      nascimento = f.nascimento;
    } else {
      if (!f.tipoEmpresa || !(TIPOS_EMPRESA as readonly string[]).includes(f.tipoEmpresa))
        throw new BadRequestException(`Tipo de empresa deve ser um destes: ${TIPOS_EMPRESA.join(', ')}.`);
      tipoEmpresa = f.tipoEmpresa as TipoEmpresa;
    }

    let contaId: string;
    try {
      ({ contaId } = await this.gateway.criarContaRecebedor({
        nome: r.nome,
        email,
        cpfCnpj,
        celular,
        faturamentoMensalCentavos: f.faturamentoMensalCentavos,
        cep,
        endereco: f.endereco,
        numero: f.numero,
        complemento: f.complemento ?? null,
        bairro: f.bairro,
        nascimento,
        tipoEmpresa,
      }));
    } catch (e) {
      if (e instanceof ErroGateway) throw new ServiceUnavailableException(e.message);
      throw e;
    }
    await this.salvar(restauranteId, contaId, email);
    return this.situacao(restauranteId);
  }

  /** Restaurante que já tem conta no gateway: informa a carteira (no Asaas, o walletId) para receber nela. */
  async usarContaExistente(restauranteId: string, contaId: string) {
    if (!/^[\w-]{8,64}$/.test(contaId)) throw new BadRequestException('Identificador da conta inválido.');
    await this.salvar(restauranteId, contaId, null);
    return this.situacao(restauranteId);
  }

  /** Desliga o pagamento pelo app; os pedidos já pagos continuam na conta antiga e o cliente volta a pagar na entrega. */
  async desconectar(restauranteId: string) {
    await this.db
      .update(restaurantes)
      .set({ contaGatewayId: null, contaGatewayEmail: null, contaGatewayCriadaEm: null, recebeNaEntrega: true })
      .where(eq(restaurantes.id, restauranteId));
    return this.situacao(restauranteId);
  }

  private async salvar(restauranteId: string, contaId: string, email: string | null) {
    await this.db
      .update(restaurantes)
      .set({ contaGatewayId: contaId, contaGatewayEmail: email, contaGatewayCriadaEm: new Date(), recebeOnline: true })
      .where(eq(restaurantes.id, restauranteId));
  }

  private async buscar(restauranteId: string) {
    const [r] = await this.db.select().from(restaurantes).where(eq(restaurantes.id, restauranteId)).limit(1);
    return r!;
  }
}
