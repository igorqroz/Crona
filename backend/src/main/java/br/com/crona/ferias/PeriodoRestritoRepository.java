package br.com.crona.ferias;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.LocalDate;
import java.util.List;

public interface PeriodoRestritoRepository extends JpaRepository<PeriodoRestrito, Long> {

    /** Restrições da empresa toda ou do departamento informado que encostam nas datas. */
    @Query("""
            select r from PeriodoRestrito r
            where r.empresa.id = :empresaId
              and (r.departamento is null or r.departamento.id = :departamentoId)
              and r.dataInicio <= :fim and r.dataFim >= :inicio
            order by r.dataInicio
            """)
    List<PeriodoRestrito> queEncostam(@Param("empresaId") Long empresaId,
                                     @Param("departamentoId") Long departamentoId,
                                     @Param("inicio") LocalDate inicio,
                                     @Param("fim") LocalDate fim);

    /** Fase 8c: todas as restrições da empresa (de qualquer departamento) que encostam nas datas. */
    @Query("""
            select r from PeriodoRestrito r
                left join fetch r.departamento
            where r.empresa.id = :empresaId
              and r.dataInicio <= :fim and r.dataFim >= :inicio
            order by r.dataInicio
            """)
    List<PeriodoRestrito> daEmpresaQueEncostam(@Param("empresaId") Long empresaId,
                                               @Param("inicio") LocalDate inicio,
                                               @Param("fim") LocalDate fim);

    // Cadastros 3b: a lista da tela (o departamento vem junto, sem N+1) e a busca de um período da empresa.
    @org.springframework.data.jpa.repository.EntityGraph(attributePaths = "departamento")
    List<PeriodoRestrito> findByEmpresaIdOrderByDataInicioAsc(Long empresaId);

    @org.springframework.data.jpa.repository.EntityGraph(attributePaths = "departamento")
    java.util.Optional<PeriodoRestrito> findByIdAndEmpresaId(Long id, Long empresaId);
}
