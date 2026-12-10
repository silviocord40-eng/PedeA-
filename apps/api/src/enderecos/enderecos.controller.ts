import { BadRequestException, Controller, Get, Query, UseGuards } from '@nestjs/common';
import { LiberadoSoTelefone } from '../auth/acesso.js';
import { AutenticadoGuard } from '../auth/auth.guard.js';
import { EnderecosService } from './enderecos.service.js';

/** Busca de endereço para o cadastro do cliente. Só para quem entrou, para não gastar a cota do Google à toa. */
@Controller('enderecos')
@UseGuards(AutenticadoGuard)
@LiberadoSoTelefone()
export class EnderecosController {
  constructor(private readonly enderecos: EnderecosService) {}

  /** O app pergunta se a busca do Google está ligada. */
  @Get('busca')
  busca() {
    return { disponivel: this.enderecos.disponivel };
  }

  @Get('sugestoes')
  async sugestoes(@Query('texto') texto?: string, @Query('sessao') sessao?: string, @Query('cidade') cidade?: string) {
    const t = (texto ?? '').trim();
    if (t.length < 3) return [];
    if (t.length > 200) throw new BadRequestException('Endereço muito longo.');
    return this.enderecos.sugestoes(t, sessaoValida(sessao), cidade?.trim().slice(0, 80) || undefined);
  }

  @Get('detalhe')
  detalhe(@Query('id') id?: string, @Query('sessao') sessao?: string) {
    if (!id) throw new BadRequestException('Escolha um endereço.');
    return this.enderecos.detalhe(id, sessaoValida(sessao));
  }

  @Get('reverso')
  async reverso(@Query('latitude') lat?: string, @Query('longitude') lng?: string) {
    const latitude = Number(lat);
    const longitude = Number(lng);
    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 ||
      Math.abs(longitude) > 180
    ) {
      throw new BadRequestException('Localização inválida.');
    }
    return { endereco: await this.enderecos.reverso(latitude, longitude), latitude, longitude };
  }
}

function sessaoValida(sessao?: string): string {
  if (!sessao || !/^[\w-]{8,64}$/.test(sessao)) throw new BadRequestException('Sessão de busca inválida.');
  return sessao;
}
