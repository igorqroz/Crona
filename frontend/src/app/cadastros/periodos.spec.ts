import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';

import { DadosDoPeriodo, DepartamentoResumo, PeriodoRestrito } from '../nucleo/modelos';
import { CadastrosApi } from './cadastros-api';
import { Periodos } from './periodos';

/*
 * Tela Cadastros > Períodos restritos, do RH (teste de componente), com o painel de criar e editar.
 * As contas e a validação já são testadas em periodos.regras.spec.ts.
 * "Hoje" é 03/03/2027.
 */
describe('Periodos', () => {
  const fechamento: PeriodoRestrito = {
    id: 1,
    motivo: 'Fechamento',
    dataInicio: '2027-03-29',
    dataFim: '2027-03-31',
    departamento: { id: 5, nome: 'Financeiro' },
    tipo: 'BLOQUEIO',
  };
  const alta: PeriodoRestrito = {
    id: 2,
    motivo: 'Alta temporada',
    dataInicio: '2027-12-20',
    dataFim: '2027-12-20',
    departamento: null,
    tipo: 'ALERTA',
  };
  const antigo: PeriodoRestrito = { ...alta, id: 3, motivo: 'Inventário', dataInicio: '2027-01-05', dataFim: '2027-01-06' };
  const departamentos: DepartamentoResumo[] = [{ id: 5, nome: 'Financeiro', pessoas: 2, limiteFora: 1 }];

  let api: Record<
    'periodosRestritos' | 'departamentos' | 'criarPeriodo' | 'alterarPeriodo' | 'excluirPeriodo',
    ReturnType<typeof vi.fn>
  >;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2027, 2, 3, 10, 0));
    api = {
      periodosRestritos: vi.fn(() => of([alta, fechamento, antigo])),
      departamentos: vi.fn(() => of(departamentos)),
      criarPeriodo: vi.fn((d: DadosDoPeriodo) => of({ ...fechamento, id: 9, motivo: d.motivo })),
      alterarPeriodo: vi.fn((_id: number, d: DadosDoPeriodo) => of({ ...fechamento, motivo: d.motivo })),
      excluirPeriodo: vi.fn(() => of(undefined)),
    };
  });

  afterEach(() => vi.useRealTimers());

  const esperar = () => new Promise((r) => setTimeout(r, 0));

  async function criar() {
    TestBed.configureTestingModule({ imports: [Periodos], providers: [{ provide: CadastrosApi, useValue: api }] });
    const fixture = TestBed.createComponent(Periodos);
    const estabilizar = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      await esperar();
    };
    await estabilizar();
    const elemento = fixture.nativeElement as HTMLElement;
    const botao = (nome: string) =>
      [...elemento.querySelectorAll('button')].find(
        (b) => b.getAttribute('aria-label') === nome || b.textContent?.replace(/\s+/g, ' ').trim() === nome,
      ) as HTMLButtonElement | undefined;
    const clicar = async (nome: string) => {
      botao(nome)!.focus();
      botao(nome)!.click();
      await estabilizar();
    };
    const linhas = () =>
      [...elemento.querySelectorAll('tbody tr:not(.confirmar)')].map((tr) =>
        [...tr.querySelectorAll('td')].slice(0, 4).map((td) =>
          // A primeira célula tem a data e a duração em elementos separados.
          td.querySelector('strong')
            ? [...td.children].map((c) => c.textContent?.trim()).join(' | ')
            : td.textContent?.trim(),
        ),
      );
    const dialogo = () => elemento.querySelector('[role="dialog"]') as HTMLElement | null;
    const campo = (rotulo: 'motivo' | 'inicio' | 'fim' | 'vale') =>
      elemento.querySelector(`[aria-labelledby="rotulo-${rotulo}"]`) as HTMLInputElement & HTMLSelectElement;
    const preencher = async (rotulo: 'motivo' | 'inicio' | 'fim' | 'vale', valor: string) => {
      const c = campo(rotulo);
      c.value = valor;
      c.dispatchEvent(new Event(c.tagName === 'SELECT' ? 'change' : 'input'));
      await estabilizar();
    };
    const enviar = async () => {
      elemento.querySelector('form')!.dispatchEvent(new Event('submit'));
      await estabilizar();
    };
    const sucesso = () => elemento.querySelector('#feito')?.textContent?.trim();
    return { elemento, botao, clicar, linhas, dialogo, campo, preencher, enviar, sucesso, estabilizar };
  }

  it('lista os próximos por início, com datas, duração, quem é afetado e o tipo', async () => {
    const { linhas, elemento } = await criar();

    expect(linhas()).toEqual([
      ['29/03 – 31/03/2027 | 3 dias', 'Fechamento', 'Financeiro', 'Bloqueio'],
      ['20/12/2027 | 1 dia', 'Alta temporada', 'Empresa toda', 'Alerta'],
    ]);
    const selos = [...elemento.querySelectorAll('tbody .selo')].map((s) => s.className);
    expect(selos).toEqual(['selo selo-perigo', 'selo selo-alerta']);
    expect(elemento.querySelector('.segmentado')?.textContent?.replace(/\s+/g, ' ')).toContain('Próximos · 2');
  });

  it('"Passados" mostra os que já acabaram, e o botão fica apertado', async () => {
    const { clicar, linhas, botao } = await criar();

    await clicar('Passados · 1');

    expect(linhas().map((l) => l[1])).toEqual(['Inventário']);
    expect(botao('Passados · 1')!.getAttribute('aria-pressed')).toBe('true');
    expect(botao('Próximos · 2')!.getAttribute('aria-pressed')).toBe('false');
  });

  it('aba sem nada: diz isso', async () => {
    api.periodosRestritos.mockReturnValue(of([antigo]));
    const { elemento } = await criar();

    expect(elemento.textContent).toContain('Nenhum período pela frente.');
  });

  it('nenhum período: vazio com o convite, que abre o painel', async () => {
    api.periodosRestritos.mockReturnValue(of([]));
    const { elemento, clicar, dialogo } = await criar();
    expect(elemento.querySelector('.vazio strong')?.textContent).toBe('Nenhum período restrito');

    await clicar('Cadastrar o primeiro período');

    expect(dialogo()?.querySelector('h2')?.textContent).toBe('Novo período restrito');
  });

  it('erro ao carregar: avisa, e "Tentar de novo" busca outra vez', async () => {
    api.periodosRestritos.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 500 })));
    const { elemento, clicar, linhas } = await criar();
    expect(elemento.querySelector('[role="alert"]')?.textContent).toContain('Não foi possível carregar os períodos.');

    await clicar('Tentar de novo');

    expect(linhas()).toHaveLength(2);
  });

  describe('o painel', () => {
    it('novo: diálogo modal, foco no motivo, ALERTA marcado e "Empresa toda"', async () => {
      const { clicar, dialogo, campo, elemento } = await criar();

      await clicar('Novo período');

      expect(dialogo()!.getAttribute('aria-modal')).toBe('true');
      expect(dialogo()!.getAttribute('aria-labelledby')).toBe('periodo-titulo');
      expect(document.activeElement?.id).toBe('periodo-motivo');
      expect(elemento.querySelector<HTMLInputElement>('input[name="tipo"]:checked')!.value).toBe('ALERTA');
      expect(campo('vale').value).toBe('');
    });

    it('vazio: um erro por campo, foco no primeiro, sem chamar a API; corrigir tira só aquele erro', async () => {
      const { clicar, enviar, preencher, campo, elemento } = await criar();
      await clicar('Novo período');

      await enviar();

      expect(elemento.querySelectorAll('[aria-invalid="true"]')).toHaveLength(3);
      expect(campo('motivo').getAttribute('aria-describedby')).toBe('erro-motivo');
      expect(document.activeElement).toBe(campo('motivo'));
      expect(api.criarPeriodo).not.toHaveBeenCalled();

      await preencher('motivo', 'X');
      expect(elemento.querySelector('#erro-motivo')).toBeNull();
      expect(elemento.querySelector('#erro-inicio')).not.toBeNull();
    });

    it('criar: manda os dados limpos, fecha, mostra o sucesso com o foco e recarrega', async () => {
      const { clicar, preencher, enviar, sucesso, dialogo, elemento } = await criar();
      await clicar('Novo período');
      await preencher('motivo', '  Auditoria  ');
      await preencher('inicio', '2027-05-03');
      await preencher('fim', '2027-05-07');
      await preencher('vale', '5');
      elemento.querySelector<HTMLInputElement>('input[value="BLOQUEIO"]')!.click();

      await enviar();

      expect(api.criarPeriodo).toHaveBeenCalledWith({
        motivo: 'Auditoria',
        dataInicio: '2027-05-03',
        dataFim: '2027-05-07',
        departamentoId: 5,
        tipo: 'BLOQUEIO',
      });
      expect(dialogo()).toBeNull();
      expect(sucesso()).toBe('Período “Auditoria” criado.');
      expect(document.activeElement?.id).toBe('feito');
      expect(api.periodosRestritos).toHaveBeenCalledTimes(2);
    });

    it('"Editar X" vem preenchido, e salvar altera aquele período', async () => {
      const { clicar, dialogo, campo, preencher, enviar, sucesso } = await criar();

      await clicar('Editar Fechamento');
      expect(dialogo()!.querySelector('h2')?.textContent).toBe('Editar período');
      expect(campo('motivo').value).toBe('Fechamento');
      expect(campo('inicio').value).toBe('2027-03-29');
      expect(campo('vale').value).toBe('5');
      await preencher('motivo', 'Fechamento contábil');
      await enviar();

      expect(api.alterarPeriodo).toHaveBeenCalledWith(1, expect.objectContaining({
        motivo: 'Fechamento contábil',
        tipo: 'BLOQUEIO',
        departamentoId: 5,
      }));
      expect(sucesso()).toBe('Período “Fechamento contábil” salvo.');
    });

    it('a API recusa (422): a frase aparece no painel, que continua aberto', async () => {
      api.criarPeriodo.mockReturnValue(
        throwError(() => new HttpErrorResponse({ status: 422, error: { detail: 'Departamento 5 não encontrado.' } })),
      );
      const { clicar, preencher, enviar, dialogo } = await criar();
      await clicar('Novo período');
      await preencher('motivo', 'X');
      await preencher('inicio', '2027-05-03');
      await preencher('fim', '2027-05-03');

      await enviar();

      expect(dialogo()!.querySelector('[role="alert"]')?.textContent?.trim()).toBe('Departamento 5 não encontrado.');
    });

    it('Esc fecha e o foco volta para o botão que abriu', async () => {
      const { clicar, dialogo, botao, estabilizar } = await criar();
      await clicar('Editar Fechamento');

      dialogo()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await estabilizar();

      expect(dialogo()).toBeNull();
      expect(document.activeElement).toBe(botao('Editar Fechamento'));
    });
  });

  describe('excluir', () => {
    it('pede confirmação na linha, com o foco no "Voltar"; voltar devolve o foco ao "Excluir"', async () => {
      const { clicar, elemento } = await criar();

      await clicar('Excluir Fechamento');
      expect(elemento.querySelector('tr.confirmar')?.textContent).toContain(
        'Os pedidos novos deixam de ser conferidos contra estas datas.',
      );
      expect(document.activeElement?.id).toBe('voltar-excluir-1');
      expect(api.excluirPeriodo).not.toHaveBeenCalled();

      await clicar('Voltar');
      expect(elemento.querySelector('tr.confirmar')).toBeNull();
      expect(document.activeElement?.id).toBe('excluir-1');
    });

    it('confirmar exclui, mostra o sucesso e recarrega', async () => {
      const { clicar, sucesso } = await criar();
      await clicar('Excluir Fechamento');

      await clicar('Excluir período');

      expect(api.excluirPeriodo).toHaveBeenCalledWith(1);
      expect(sucesso()).toBe('Período “Fechamento” excluído.');
      expect(api.periodosRestritos).toHaveBeenCalledTimes(2);
    });

    it('a API recusa: o motivo aparece na confirmação', async () => {
      api.excluirPeriodo.mockReturnValue(
        throwError(() => new HttpErrorResponse({ status: 404, error: { detail: 'Período 1 não encontrado.' } })),
      );
      const { clicar, elemento } = await criar();
      await clicar('Excluir Fechamento');

      await clicar('Excluir período');

      expect(elemento.querySelector('tr.confirmar [role="alert"]')?.textContent).toBe('Período 1 não encontrado.');
    });

    it('trocar de aba fecha a confirmação aberta', async () => {
      const { clicar, elemento } = await criar();
      await clicar('Excluir Fechamento');

      await clicar('Passados · 1');
      await clicar('Próximos · 2');

      expect(elemento.querySelector('tr.confirmar')).toBeNull();
    });
  });
});
