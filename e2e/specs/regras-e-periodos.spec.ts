import { APIRequestContext, expect, test } from '@playwright/test';

import { excluirPeriodosRestritos, iso, proximasFeriasValidas } from '../fixtures/api';
import { BRUNO, RAFAEL, ROBERTO } from '../fixtures/contas';
import { LoginPagina } from '../pages/login.page';
import { PeriodosPagina } from '../pages/periodos.page';
import { RegrasPagina } from '../pages/regras.page';
import { SolicitarPagina } from '../pages/solicitar.page';

/** "2027-01-11" → "11/01" (o formato das datas nas telas). */
const diaMes = (data: string) => `${data.slice(8, 10)}/${data.slice(5, 7)}`;

/**
 * Período restrito de ponta a ponta: o RH bloqueia umas datas para a Engenharia, o Bruno (da
 * Engenharia) tenta pedir férias nelas e não consegue; o RH exclui o bloqueio e as mesmas datas
 * voltam a valer.
 *
 * Por que o Bruno, e não a Ana? Os testes que aprovam férias gastam o saldo da Ana; depois de
 * algumas execuções, não sobra data válida para ela. O Bruno só simula (não envia o pedido),
 * então o saldo dele nunca acaba.
 *
 * Por que só a Engenharia, e datas a ~4 meses? Os arquivos de teste rodam EM PARALELO no mesmo
 * banco, e a Ana também é da Engenharia. Um bloqueio na empresa toda, ou nas datas que o
 * ferias.spec escolhe (a partir de 5 semanas), podia atrapalhar os outros testes. Aqui as datas
 * começam a ~110 dias (o cancelamento usa ~180), e o bloqueio é desfeito no fim.
 *
 * Repetível: o motivo ganha um sufixo único, e as datas vêm da API (as que ela aceitaria hoje).
 * Se o teste falhar no meio, o período criado ficaria no banco e atrapalharia a próxima execução;
 * por isso a limpeza pela API roda antes e depois (só os períodos com o prefixo deste teste).
 */
const PREFIXO = 'E2E bloqueio ';

// Num describe, para a limpeza valer SÓ para este teste (o das Regras roda ao mesmo tempo).
test.describe('Períodos restritos', () => {
  const limpar = ({ request }: { request: APIRequestContext }) =>
    excluirPeriodosRestritos(request, RAFAEL, PREFIXO);
  test.beforeEach(limpar);
  test.afterEach(limpar);

  test('Rafael (RH) bloqueia datas da Engenharia, Bruno não consegue pedir nelas, e o RH desfaz', async ({
    browser,
    request,
  }) => {
    const DIAS = 10;
    const { inicio, fim } = await proximasFeriasValidas(request, BRUNO, DIAS, 110);
    const MOTIVO = `${PREFIXO}${Date.now().toString(36)}`;

    const rafael = await (await browser.newContext()).newPage();
    const bruno = await (await browser.newContext()).newPage();
    const periodos = new PeriodosPagina(rafael);

    await test.step(`Rafael cria um Bloqueio de ${inicio} a ${fim}, só para a Engenharia`, async () => {
      await new LoginPagina(rafael).entrar(RAFAEL);
      await periodos.abrir();
      await periodos.criar({
        motivo: MOTIVO,
        inicio,
        fim,
        valePara: 'Engenharia',
        tipo: 'Bloqueio',
      });

      await expect(periodos.mensagemDeSucesso).toHaveText(`Período “${MOTIVO}” criado.`);
      await expect(periodos.painel).toHaveCount(0); // o painel fechou
      const linha = periodos.linha(MOTIVO);
      await expect(linha).toContainText(`${diaMes(inicio)} – ${diaMes(fim)}/${fim.slice(0, 4)}`);
      await expect(linha).toContainText(`${DIAS} dias`);
      await expect(linha).toContainText('Engenharia');
      await expect(linha).toContainText('Bloqueio');
    });

    await test.step('Bruno escolhe essas datas: a tela mostra o motivo e não deixa enviar', async () => {
      await new LoginPagina(bruno).entrar(BRUNO);
      const solicitar = new SolicitarPagina(bruno);
      await solicitar.abrir();
      await solicitar.escolherPeriodo(inicio, fim);

      await expect(solicitar.resumo).toContainText(
        `Período restrito: ${MOTIVO} (${diaMes(inicio)} a ${diaMes(fim)}). Não é possível tirar férias nessas datas.`,
      );
      await expect(solicitar.botaoEnviar(ROBERTO.nome)).toBeDisabled();
    });

    await test.step('Rafael exclui o bloqueio (com confirmação)', async () => {
      await periodos.excluir(MOTIVO);

      await expect(periodos.mensagemDeSucesso).toHaveText(`Período “${MOTIVO}” excluído.`);
      await expect(periodos.linha(MOTIVO)).toHaveCount(0);
    });

    await test.step('Bruno escolhe as mesmas datas de novo: agora pode enviar', async () => {
      const solicitar = new SolicitarPagina(bruno);
      await solicitar.abrir();
      await solicitar.escolherPeriodo(inicio, fim);

      await expect(solicitar.resumo).toContainText(new RegExp(`Duração\\s*${DIAS} dias`));
      await expect(solicitar.resumo).not.toContainText('Período restrito');
      await expect(solicitar.botaoEnviar(ROBERTO.nome)).toBeEnabled();
    });

    await rafael.context().close();
    await bruno.context().close();
  });
});

/**
 * Regras de férias de ponta a ponta: o RH muda a antecedência mínima, descarta, muda de novo e
 * salva; a regra continua lá depois de recarregar a página (veio do banco). No fim o teste
 * devolve o valor que estava antes.
 *
 * O efeito da regra nos pedidos é conferido nos testes da API (RegrasDaEmpresaApiTest). Aqui o
 * valor muda só um pouco (+2 dias, ainda bem abaixo das 5 semanas dos outros testes E2E), para
 * não mudar o resultado de nenhum teste que esteja rodando ao mesmo tempo.
 */
test('Rafael (RH) muda a antecedência mínima: descartar volta atrás, salvar fica no banco', async ({
  page,
}) => {
  const regras = new RegrasPagina(page);
  await new LoginPagina(page).entrar(RAFAEL);
  await regras.abrir();
  await expect(regras.antecedencia).toBeVisible();

  const original = Number(await regras.antecedencia.inputValue());
  const novo = original + 2;
  /** A data que a prévia mostra: hoje + N dias, "08/01/2027". */
  const primeiroDia = (dias: number) => {
    const agora = new Date();
    const [ano, mes, dia] = iso(
      new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + dias),
    ).split('-');
    return `${dia}/${mes}/${ano}`;
  };

  await test.step(`sem mexer, a barra de salvar não aparece e a prévia usa ${original} dias`, async () => {
    await expect(regras.barraDeAlteracoes).toHaveCount(0);
    await expect(regras.previaDaAntecedencia).toContainText(primeiroDia(original));
  });

  await test.step(`muda para ${novo}: a prévia acompanha; "Descartar" volta para ${original}`, async () => {
    await regras.antecedencia.fill(String(novo));
    await expect(regras.previaDaAntecedencia).toContainText(primeiroDia(novo));
    await expect(regras.barraDeAlteracoes).toBeVisible();

    await regras.descartar();
    await expect(regras.antecedencia).toHaveValue(String(original));
    await expect(regras.barraDeAlteracoes).toHaveCount(0);
  });

  await test.step(`muda para ${novo} e salva: depois de recarregar, continua ${novo}`, async () => {
    await regras.antecedencia.fill(String(novo));
    await regras.salvar();
    await expect(regras.mensagemDeSucesso).toHaveText(
      'Regras salvas. Valem para os próximos pedidos.',
    );
    await expect(regras.barraDeAlteracoes).toHaveCount(0);

    await page.reload();
    await expect(regras.antecedencia).toHaveValue(String(novo));
  });

  await test.step(`devolve os ${original} dias de antes`, async () => {
    await regras.antecedencia.fill(String(original));
    await regras.salvar();
    await expect(regras.mensagemDeSucesso).toHaveText(
      'Regras salvas. Valem para os próximos pedidos.',
    );
  });
});
