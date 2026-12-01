import { HttpErrorResponse } from '@angular/common/http';

import { dataLocal, diaMes, diaMesAno } from '../nucleo/datas';
import { DadosDoPeriodo, PeriodoRestrito, Problema } from '../nucleo/modelos';

/*
 * As contas e a validação da tela de Períodos restritos (EMP-05), sem Angular.
 */

/** "28/12 – 08/01/2027" (um dia só: "08/01/2027"). */
export function datasDoPeriodo(inicio: string, fim: string): string {
  return inicio === fim ? diaMesAno(fim) : `${diaMes(inicio)} – ${diaMesAno(fim)}`;
}

/** Quantos dias, contando o primeiro e o último: "12 dias", "1 dia". */
export function duracao(inicio: string, fim: string): string {
  const dias = Math.round((dataLocal(fim).getTime() - dataLocal(inicio).getTime()) / 86_400_000) + 1;
  return dias === 1 ? '1 dia' : `${dias} dias`;
}

/**
 * Separa em próximos (com fim de hoje em diante, inclusive os que estão acontecendo; do início
 * mais perto para o mais longe) e passados (do mais recente para o mais antigo).
 * @param hoje "2026-11-30"
 */
export function separar(periodos: PeriodoRestrito[], hoje: string): { proximos: PeriodoRestrito[]; passados: PeriodoRestrito[] } {
  const proximos = periodos.filter((p) => p.dataFim >= hoje).sort((a, b) => a.dataInicio.localeCompare(b.dataInicio));
  const passados = periodos.filter((p) => p.dataFim < hoje).sort((a, b) => b.dataFim.localeCompare(a.dataFim));
  return { proximos, passados };
}

export type ErrosDoPeriodo = Partial<Record<'motivo' | 'dataInicio' | 'dataFim', string>>;

/** As mesmas mensagens da API. Vazio = pode salvar. */
export function validarPeriodo(dados: DadosDoPeriodo): ErrosDoPeriodo {
  const erros: ErrosDoPeriodo = {};
  if (!dados.motivo.trim()) {
    erros.motivo = 'Informe o motivo.';
  } else if (dados.motivo.trim().length > 200) {
    erros.motivo = 'O motivo pode ter no máximo 200 caracteres.';
  }
  if (!dados.dataInicio) {
    erros.dataInicio = 'Informe o primeiro dia.';
  }
  if (!dados.dataFim) {
    erros.dataFim = 'Informe o último dia.';
  } else if (dados.dataInicio && dados.dataFim < dados.dataInicio) {
    erros.dataFim = 'O último dia precisa ser igual ou depois do primeiro.';
  }
  return erros;
}

/** 400 traz um erro por campo; o resto vira uma frase geral. */
export function errosDoPeriodo(resposta: HttpErrorResponse): { campos: ErrosDoPeriodo; geral: string | null } {
  const problema = resposta.error as Problema | null;
  if (problema?.erros) {
    return { campos: problema.erros as ErrosDoPeriodo, geral: null };
  }
  return { campos: {}, geral: problema?.detail ?? 'Não foi possível salvar. Tente de novo.' };
}
