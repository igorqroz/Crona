import { expect, test } from '@playwright/test';

import { RAFAEL } from '../fixtures/contas';
import { LoginPagina } from '../pages/login.page';

/**
 * BUG-09 (registro em docs/plano-de-testes.md): em páginas longas o menu lateral esticava junto,
 * e o "Sair" e a versão ficavam fora da tela.
 *
 * É um defeito de aparência: o teste de componente (jsdom) não desenha a página, então só um
 * navegador de verdade pega. A janela é baixa de propósito, para a página ser "longa" sem depender
 * de quantos dados há no banco. O Rafael é quem tem o menu com mais itens.
 */
test.use({ viewport: { width: 1280, height: 600 } });

test('BUG-09: numa página longa, o "Sair" e a versão continuam na tela antes e depois de rolar', async ({ page }) => {
  await new LoginPagina(page).entrar(RAFAEL);
  await page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Regras de férias' }).click();
  await expect(page.getByRole('heading', { name: 'Regras de férias', level: 1 })).toBeVisible();
  await expect(page.locator('section[aria-labelledby="titulo-rh"]')).toBeVisible(); // a página terminou de carregar

  const sair = page.getByRole('button', { name: 'Sair' });
  const versao = page.getByText(/^Crona v\d+\.\d+\.\d+$/);

  // Guarda do próprio teste: a página precisa ser mais alta que a janela, senão ele não prova nada.
  const alturas = await page.evaluate(() => [document.documentElement.scrollHeight, window.innerHeight]);
  expect(alturas[0]).toBeGreaterThan(alturas[1]);

  await expect(sair).toBeInViewport();
  await expect(versao).toBeInViewport();

  await page.mouse.wheel(0, 5000);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);

  await expect(sair).toBeInViewport();
  await expect(versao).toBeInViewport();

  // Com a janela baixa, os links do menu continuam alcançáveis (a lista deles rola sozinha).
  const ultimo = page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Regras de férias' });
  await ultimo.scrollIntoViewIfNeeded();
  await expect(ultimo).toBeInViewport();
});
