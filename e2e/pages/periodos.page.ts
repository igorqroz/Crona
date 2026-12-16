import { Locator, Page } from '@playwright/test';

/**
 * PAGE OBJECT de Cadastros > Períodos restritos (só o RH). Ver o comentário de pages/solicitar.page.ts.
 *
 * Os botões de cada linha têm o motivo no nome acessível ("Excluir Fechamento do ano"),
 * então dá para achar o botão certo sem procurar a linha.
 */
export interface NovoPeriodo {
  motivo: string;
  /** "2027-03-29" (o campo é um <input type="date">) */
  inicio: string;
  fim: string;
  /** O nome do departamento, ou "Empresa toda". */
  valePara: string;
  tipo: 'Alerta' | 'Bloqueio';
}

export class PeriodosPagina {
  constructor(private readonly page: Page) {}

  async abrir(): Promise<void> {
    await this.page
      .getByRole('navigation', { name: 'Principal' })
      .getByRole('link', { name: 'Períodos restritos' })
      .click();
  }

  /** Abre o painel de período novo, preenche e clica em "Criar período". */
  async criar(periodo: NovoPeriodo): Promise<void> {
    // Sem nenhum período, a tela mostra o "vazio" com outro botão; com períodos, "Novo período".
    await this.page
      .getByRole('button', { name: /^(Novo período|Cadastrar o primeiro período)$/ })
      .click();
    const painel = this.painel;
    await painel.getByRole('textbox', { name: 'Motivo' }).fill(periodo.motivo);
    await painel.getByLabel('Primeiro dia').fill(periodo.inicio);
    await painel.getByLabel('Último dia').fill(periodo.fim);
    await painel
      .getByRole('combobox', { name: 'Vale para' })
      .selectOption({ label: periodo.valePara });
    // O nome do botão de opção é o título E a explicação ("Bloqueio O pedido não pode...").
    await painel.getByRole('radio', { name: new RegExp(`^${periodo.tipo}`) }).check();
    await painel.getByRole('button', { name: 'Criar período' }).click();
  }

  /** Clica em "Excluir X" e confirma em "Excluir período". */
  async excluir(motivo: string): Promise<void> {
    await this.page.getByRole('button', { name: `Excluir ${motivo}`, exact: true }).click();
    await this.page
      .getByRole('group', { name: `Excluir ${motivo}` })
      .getByRole('button', { name: 'Excluir período' })
      .click();
  }

  /** A linha do período na tabela (datas, duração, motivo, vale para, tipo). */
  linha(motivo: string): Locator {
    return this.page
      .getByRole('row')
      .filter({ has: this.page.getByRole('cell', { name: motivo, exact: true }) });
  }

  get painel(): Locator {
    return this.page.getByRole('dialog', { name: /período/ });
  }

  get mensagemDeSucesso(): Locator {
    return this.page.getByRole('status');
  }
}
