import { Locator, Page } from '@playwright/test';

/**
 * PAGE OBJECT de Cadastros > Regras de férias (só o RH). Ver o comentário de pages/solicitar.page.ts.
 *
 * A tela tem uma barra "Alterações não salvas", que só aparece quando algo mudou.
 */
export class RegrasPagina {
  readonly antecedencia: Locator;
  readonly barraDeAlteracoes: Locator;

  constructor(private readonly page: Page) {
    this.antecedencia = page.getByRole('spinbutton', { name: 'Pedir pelo menos (dias antes)' });
    this.barraDeAlteracoes = page.getByRole('region', { name: 'Alterações não salvas' });
  }

  async abrir(): Promise<void> {
    await this.page
      .getByRole('navigation', { name: 'Principal' })
      .getByRole('link', { name: 'Regras de férias' })
      .click();
  }

  async salvar(): Promise<void> {
    await this.barraDeAlteracoes.getByRole('button', { name: 'Salvar regras' }).click();
  }

  async descartar(): Promise<void> {
    await this.barraDeAlteracoes.getByRole('button', { name: 'Descartar' }).click();
  }

  /** "Um pedido feito hoje (06/12) pode começar a partir de 08/01/2027." */
  get previaDaAntecedencia(): Locator {
    return this.page.getByText(/pode começar a partir de/);
  }

  get mensagemDeSucesso(): Locator {
    return this.page.getByRole('status');
  }
}
