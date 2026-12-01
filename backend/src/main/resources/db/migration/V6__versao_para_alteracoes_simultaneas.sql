-- =====================================================================
-- Alterações simultâneas no mesmo registro ("atualização perdida").
--
-- O problema: o colaborador cancela um pedido no mesmo instante em que o gestor o aprova. Os
-- dois leem "em análise", os dois gravam, e o último apaga o que o primeiro fez sem avisar.
--
-- A solução (trava otimista): cada linha ganha um número de versão. O Hibernate grava com
-- "UPDATE ... WHERE id = ? AND versao = <a que eu li>" e soma 1. Se alguém gravou antes, a
-- versão já mudou, nenhuma linha é atualizada e a operação inteira é desfeita (a API responde 409).
--
-- Os registros que já existem começam na versão 0.
-- =====================================================================

ALTER TABLE solicitacao_ferias ADD COLUMN versao BIGINT NOT NULL DEFAULT 0;
ALTER TABLE negociacao         ADD COLUMN versao BIGINT NOT NULL DEFAULT 0;
