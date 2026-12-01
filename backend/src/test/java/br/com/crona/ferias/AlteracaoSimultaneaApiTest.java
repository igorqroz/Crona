package br.com.crona.ferias;

import br.com.crona.ApiTestBase;
import br.com.crona.compartilhado.RelogioConfig;
import com.jayway.jsonpath.JsonPath;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import javax.sql.DataSource;
import java.sql.Connection;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.temporal.TemporalAdjusters;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Duas pessoas mexendo no MESMO registro ao mesmo tempo (trava otimista, V6 + @Version).
 *
 * Chamadas uma depois da outra não reproduzem o problema: elas precisam se SOBREPOR. Aqui:
 * <ol>
 *   <li>a "primeira pessoa" grava direto no banco, numa conexão à parte, e ainda NÃO confirma;</li>
 *   <li>a segunda faz a ação pela API (em outra thread): ela lê o registro como estava antes e,
 *       na hora de gravar, fica esperando a linha;</li>
 *   <li>a primeira confirma. A segunda descobre que a versão mudou: 409, e nada dela fica salvo.</li>
 * </ol>
 *
 * Por isso este teste NÃO é {@code @Transactional}: os dados são gravados de verdade. Ele cria as
 * próprias pessoas (e-mails @concorrencia.crona) e apaga tudo no fim.
 */
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class AlteracaoSimultaneaApiTest extends ApiTestBase {

    private static final String CONFLITO = "Este registro foi alterado por outra pessoa. Atualize a tela e tente de novo.";

    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private DataSource dataSource;
    @Autowired
    private FeriadoRepository feriadoRepository;

    private Long gestor;
    private Long lia;
    private Long noa;
    private LocalDate segunda;

    @BeforeEach
    void preparar() throws Exception {
        apagar();
        gestor = cadastrar("Gil", "GESTOR", null);
        lia = cadastrar("Lia", "COLABORADOR", gestor);
        noa = cadastrar("Noa", "COLABORADOR", gestor);
        segunda = segundaSemFeriado(LocalDate.now(RelogioConfig.FUSO).plusDays(45));
    }

    @AfterEach
    void apagar() {
        String nossos = "(SELECT id FROM colaborador WHERE email LIKE '%@concorrencia.crona')";
        jdbc.update("DELETE FROM notificacao WHERE destinatario_id IN " + nossos);
        jdbc.update("DELETE FROM proposta_negociacao WHERE negociacao_id IN "
                + "(SELECT id FROM negociacao WHERE solicitante_id IN " + nossos + ")");
        jdbc.update("DELETE FROM negociacao WHERE solicitante_id IN " + nossos);
        jdbc.update("DELETE FROM solicitacao_ferias WHERE colaborador_id IN " + nossos);
        jdbc.update("DELETE FROM periodo_aquisitivo WHERE colaborador_id IN " + nossos);
        jdbc.update("DELETE FROM colaborador WHERE email LIKE '%@concorrencia.crona' AND gestor_id IS NOT NULL");
        jdbc.update("DELETE FROM colaborador WHERE email LIKE '%@concorrencia.crona'");
    }

    // ------------------------------------------------------------------ pedido

    @Test
    @DisplayName("o colaborador cancela enquanto o gestor aprova: o gestor leva 409, o pedido fica CANCELADO e ninguém é avisado da aprovação")
    void cancelouEnquantoAprovava() throws Exception {
        Long pedido = pedido(lia, segunda, "AGUARDANDO_GESTOR");
        int avisos = avisosDe(lia);

        var resposta = enquantoOutraPessoaGrava(
                "UPDATE solicitacao_ferias SET status = 'CANCELADA', versao = versao + 1 WHERE id = " + pedido,
                post("/aprovacoes/" + pedido + "/aprovar").with(como(gestor, "GESTOR"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"mesmoAssim\": true, \"mensagem\": \"ok\"}"));

        assertConflito(resposta);
        assertThat(statusDoPedido(pedido)).isEqualTo("CANCELADA");
        assertThat(avisosDe(lia)).isEqualTo(avisos);
    }

    @Test
    @DisplayName("o gestor aprova enquanto o colaborador cancela: o colaborador leva 409 e o pedido continua APROVADO")
    void aprovouEnquantoCancelava() throws Exception {
        Long pedido = pedido(lia, segunda, "AGUARDANDO_GESTOR");
        int avisos = avisosDe(gestor);

        var resposta = enquantoOutraPessoaGrava(
                "UPDATE solicitacao_ferias SET status = 'APROVADA', versao = versao + 1 WHERE id = " + pedido,
                post("/minhas-ferias/solicitacoes/" + pedido + "/cancelar").with(como(lia, "COLABORADOR")));

        assertConflito(resposta);
        assertThat(statusDoPedido(pedido)).isEqualTo("APROVADA");
        assertThat(avisosDe(gestor)).isEqualTo(avisos);
    }

    // ------------------------------------------------------------------ negociação

    @Test
    @DisplayName("troca: quem propôs cancela enquanto o colega aceita: o colega leva 409, a troca fica CANCELADA e ninguém é avisado do aceite")
    void cancelouEnquantoAceitava() throws Exception {
        Long pedidoDaLia = pedido(lia, segunda, "APROVADA");
        LocalDate depois = segundaSemFeriado(segunda.plusWeeks(5));
        Long pedidoDaNoa = pedido(noa, depois, "APROVADA");
        var json = mockMvc.perform(post("/minhas-ferias/negociacoes").with(como(lia, "COLABORADOR"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"pedidoDoColegaId": %d, "pedidoDoSolicitanteId": %d,
                                 "inicioSolicitante": "%s", "inicioColega": "%s"}
                                """.formatted(pedidoDaNoa, pedidoDaLia, depois, segunda)))
                .andExpect(status().is2xxSuccessful())
                .andReturn().getResponse().getContentAsString();
        Long troca = ((Number) JsonPath.read(json, "$.id")).longValue();
        int avisos = avisosDe(lia);

        var resposta = enquantoOutraPessoaGrava(
                "UPDATE negociacao SET status = 'CANCELADA', versao = versao + 1 WHERE id = " + troca,
                post("/minhas-ferias/negociacoes/" + troca + "/aceitar").with(como(noa, "COLABORADOR")));

        assertConflito(resposta);
        assertThat(jdbc.queryForObject("SELECT status FROM negociacao WHERE id = ?", String.class, troca))
                .isEqualTo("CANCELADA");
        assertThat(avisosDe(lia)).isEqualTo(avisos);
    }

    // ------------------------------------------------------------------ auxiliares

    /**
     * Roda a requisição enquanto outra transação, ainda aberta, já mudou o registro. Só confirma a
     * outra depois de ver a requisição parada no banco esperando a linha (assim não é sorte de tempo).
     */
    private MvcResult enquantoOutraPessoaGrava(String sqlDaOutra, MockHttpServletRequestBuilder requisicao)
            throws Exception {
        try (Connection outra = dataSource.getConnection()) {
            outra.setAutoCommit(false);
            try {
                try (var comando = outra.createStatement()) {
                    assertThat(comando.executeUpdate(sqlDaOutra)).isEqualTo(1);
                }
                var minha = CompletableFuture.supplyAsync(() -> {
                    try {
                        return mockMvc.perform(requisicao).andReturn();
                    } catch (Exception e) {
                        throw new IllegalStateException(e);
                    }
                });
                esperarBloqueio(minha);
                outra.commit();
                return minha.get(15, TimeUnit.SECONDS);
            } finally {
                outra.rollback();   // não faz nada se já confirmou
                outra.setAutoCommit(true);
            }
        }
    }

    private void esperarBloqueio(CompletableFuture<MvcResult> requisicao) throws Exception {
        for (int tentativa = 0; tentativa < 200; tentativa++) {
            Integer parados = jdbc.queryForObject("""
                    SELECT count(*) FROM pg_stat_activity
                    WHERE datname = current_database() AND wait_event_type = 'Lock'
                    """, Integer.class);
            if (parados != null && parados > 0) {
                return;
            }
            assertThat(requisicao.isDone())
                    .as("a requisição terminou sem esperar a outra transação: as duas não se sobrepuseram")
                    .isFalse();
            Thread.sleep(50);
        }
        throw new AssertionError("A requisição não chegou a esperar a linha em 10 segundos.");
    }

    private static void assertConflito(MvcResult resposta) throws Exception {
        assertThat(resposta.getResponse().getStatus()).isEqualTo(409);
        assertThat((String) JsonPath.read(resposta.getResponse().getContentAsString(java.nio.charset.StandardCharsets.UTF_8),
                "$.detail")).isEqualTo(CONFLITO);
    }

    private Long cadastrar(String nome, String perfil, Long gestorId) throws Exception {
        var json = mockMvc.perform(post("/colaboradores").contentType(MediaType.APPLICATION_JSON).content("""
                        {"nome": "%s Teste", "email": "%s@concorrencia.crona", "senha": "segredo123",
                         "perfil": "%s", "dataAdmissao": "%s", "gestorId": %s}
                        """.formatted(nome, nome.toLowerCase(), perfil,
                        LocalDate.now(RelogioConfig.FUSO).minusMonths(18), gestorId)))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        return ((Number) JsonPath.read(json, "$.id")).longValue();
    }

    private Long pedido(Long quem, LocalDate inicio, String situacao) {
        Long periodo = jdbc.queryForObject(
                "SELECT id FROM periodo_aquisitivo WHERE colaborador_id = ? AND numero = 1", Long.class, quem);
        return jdbc.queryForObject("""
                INSERT INTO solicitacao_ferias (colaborador_id, periodo_aquisitivo_id, data_inicio, data_fim, dias_gozo, status)
                VALUES (?, ?, ?, ?, 10, ?) RETURNING id
                """, Long.class, quem, periodo, inicio, inicio.plusDays(9), situacao);
    }

    private LocalDate segundaSemFeriado(LocalDate apartirDe) {
        LocalDate dia = apartirDe.with(TemporalAdjusters.nextOrSame(DayOfWeek.MONDAY));
        while (!feriadoRepository.datasEntre(empresaDemo, dia, dia.plusDays(2)).isEmpty()) {
            dia = dia.plusWeeks(1);
        }
        return dia;
    }

    private String statusDoPedido(Long id) {
        return jdbc.queryForObject("SELECT status FROM solicitacao_ferias WHERE id = ?", String.class, id);
    }

    private int avisosDe(Long destinatario) {
        return jdbc.queryForObject("SELECT count(*) FROM notificacao WHERE destinatario_id = ?", Integer.class,
                destinatario);
    }
}
