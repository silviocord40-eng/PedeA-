import { BadRequestException, Body, Controller, Get, HttpCode, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { AutenticadoGuard, UsuarioAtual } from '../auth/auth.guard.js';
import type { Usuario } from '../auth/auth.service.js';
import { CardapioService } from '../cardapio/cardapio.service.js';
import { booleanoOpcional, lerCpf, textoOpcional } from '../comum/validar.js';
import type { DadosDaNota } from '../db/schema.js';
import { FiscalService } from './fiscal.service.js';
import { lerCodigos } from './ler-codigos.js';

/** Nota fiscal: a escolha com ou sem fiscal é só do dono; corrigir uma nota é de quem tem o acesso "Caixa". */
@Controller('restaurantes/meu/fiscal')
@UseGuards(AutenticadoGuard)
export class FiscalController {
  constructor(
    private readonly fiscal: FiscalService,
    private readonly cardapio: CardapioService,
  ) {}

  @Get()
  async ver(@UsuarioAtual() u: Usuario) {
    return this.fiscal.situacao(await this.cardapio.restauranteDoDono(u.id));
  }

  /** Ex.: { "ativo": true, "chave": "…", "padrao": { "ncm": "21069090", "cfop": "5102", "csosn": "102" } }. */
  @Patch()
  async salvar(@UsuarioAtual() u: Usuario, @Body() corpo: unknown) {
    const chave = textoOpcional(corpo, 'chave');
    if (chave && !/^[\w-]{10,200}$/.test(chave))
      throw new BadRequestException('Chave inválida. Copie de novo no painel da Focus NFe.');
    return this.fiscal.salvar(await this.cardapio.restauranteDoDono(u.id), {
      ativo: booleanoOpcional(corpo, 'ativo'),
      chave,
      padrao: lerCodigos((corpo as Record<string, unknown> | null | undefined)?.padrao),
    });
  }

  /** Tenta emitir de novo, com os dados do cliente que faltavam: { cpf?, logradouro?, numero?, bairro?, cidade?, uf?, cep? }. */
  @Post('notas/:id/corrigir')
  @HttpCode(200)
  async corrigir(@UsuarioAtual() u: Usuario, @Param('id') id: string, @Body() corpo: unknown) {
    return this.fiscal.corrigir(await this.cardapio.restauranteDoDono(u.id, 'caixa'), id, lerDados(corpo));
  }
}

function lerDados(corpo: unknown): DadosDaNota {
  const uf = textoOpcional(corpo, 'uf')?.toUpperCase();
  if (uf && !/^[A-Z]{2}$/.test(uf)) throw new BadRequestException('Estado inválido. Ex.: ES.');
  const cep = textoOpcional(corpo, 'cep')?.replace(/\D/g, '');
  if (cep && cep.length !== 8) throw new BadRequestException('O CEP tem 8 números.');
  const dados = {
    cpf: lerCpf(corpo),
    logradouro: textoOpcional(corpo, 'logradouro'),
    numero: textoOpcional(corpo, 'numero'),
    bairro: textoOpcional(corpo, 'bairro'),
    cidade: textoOpcional(corpo, 'cidade'),
    uf,
    cep,
  };
  return Object.fromEntries(Object.entries(dados).filter(([, v]) => v));
}
