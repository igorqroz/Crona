import { HttpErrorResponse } from '@angular/common/http';

import { DadosDoPeriodo, PeriodoRestrito } from '../nucleo/modelos';
import { datasDoPeriodo, duracao, errosDoPeriodo, separar, validarPeriodo } from './periodos.regras';

/* As contas e a validação dos Períodos restritos (teste unitário, sem Angular). */
describe('periodos.regras', () => {
  it('datasDoPeriodo: o intervalo com o ano no fim; um dia só, a data inteira', () => {
    expect(datasDoPeriodo('2027-03-29', '2027-03-31')).toBe('29/03 – 31/03/2027');
    expect(datasDoPeriodo('2027-03-31', '2027-03-31')).toBe('31/03/2027');
  });

  describe('duracao (conta o primeiro e o último dia)', () => {
    it.each([
      ['2027-03-31', '2027-03-31', '1 dia'],
      ['2027-03-29', '2027-03-31', '3 dias'],
      ['2027-12-28', '2028-01-08', '12 dias'], // virada do ano
      ['2028-02-28', '2028-03-01', '3 dias'], // ano bissexto
    ])('%s a %s: %s', (de, ate, esperado) => {
      expect(duracao(de, ate)).toBe(esperado);
    });
  });

  it('separar: próximos inclui o que está acontecendo e o que acaba hoje, do início mais perto; passados do mais recente', () => {
    const p = (id: number, dataInicio: string, dataFim: string) => ({ id, dataInicio, dataFim }) as PeriodoRestrito;
    const lista = [
      p(1, '2027-01-01', '2027-01-10'), // passado antigo
      p(2, '2027-03-20', '2027-03-30'), // futuro distante
      p(3, '2027-03-01', '2027-03-03'), // acaba hoje
      p(4, '2027-02-01', '2027-02-28'), // passado recente
      p(5, '2027-03-02', '2027-03-15'), // acontecendo
    ];

    const { proximos, passados } = separar(lista, '2027-03-03');

    expect(proximos.map((x) => x.id)).toEqual([3, 5, 2]);
    expect(passados.map((x) => x.id)).toEqual([4, 1]);
  });

  describe('validarPeriodo (as mesmas mensagens da API)', () => {
    const certo: DadosDoPeriodo = {
      motivo: 'Fechamento',
      dataInicio: '2027-03-29',
      dataFim: '2027-03-31',
      departamentoId: null,
      tipo: 'ALERTA',
    };

    it('tudo certo, inclusive um dia só', () => {
      expect(validarPeriodo(certo)).toEqual({});
      expect(validarPeriodo({ ...certo, dataFim: certo.dataInicio })).toEqual({});
    });

    it('tudo vazio: um erro por campo', () => {
      expect(validarPeriodo({ ...certo, motivo: '  ', dataInicio: '', dataFim: '' })).toEqual({
        motivo: 'Informe o motivo.',
        dataInicio: 'Informe o primeiro dia.',
        dataFim: 'Informe o último dia.',
      });
    });

    it('motivo: 200 letras pode, 201 não', () => {
      expect(validarPeriodo({ ...certo, motivo: 'a'.repeat(200) })).toEqual({});
      expect(validarPeriodo({ ...certo, motivo: 'a'.repeat(201) }).motivo).toBe(
        'O motivo pode ter no máximo 200 caracteres.',
      );
    });

    it('fim antes do início', () => {
      expect(validarPeriodo({ ...certo, dataFim: '2027-03-28' }).dataFim).toBe(
        'O último dia precisa ser igual ou depois do primeiro.',
      );
    });
  });

  describe('errosDoPeriodo', () => {
    const erro = (status: number, corpo: object | null) => new HttpErrorResponse({ status, error: corpo });

    it('400: um erro por campo', () => {
      expect(errosDoPeriodo(erro(400, { erros: { motivo: 'Informe o motivo.' } }))).toEqual({
        campos: { motivo: 'Informe o motivo.' },
        geral: null,
      });
    });

    it('422: a frase da API; sem corpo, uma frase genérica', () => {
      expect(errosDoPeriodo(erro(422, { detail: 'Departamento 9 não encontrado.' })).geral).toBe(
        'Departamento 9 não encontrado.',
      );
      expect(errosDoPeriodo(erro(0, null)).geral).toBe('Não foi possível salvar. Tente de novo.');
    });
  });
});
