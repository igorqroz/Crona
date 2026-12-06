# Backup e recuperação do banco

Este guia responde a uma pergunta: **se os dados forem apagados ou estragados, como voltam?**

## 1. O que pode dar errado

| Situação | Exemplo | Caminho de volta |
|---|---|---|
| Alguém mexeu errado nos dados | Um visitante da demonstração recusa ou cancela tudo (os logins são públicos) | Voltar no tempo no Neon (seção 4) |
| Uma versão nova estragou dados | Uma migração ou um bug alterou linhas que não devia | Voltar no tempo no Neon, para antes do deploy |
| O problema só foi visto dias depois | Passou da janela de histórico do Neon | Restaurar um arquivo de backup (seção 5) |
| O projeto ou a conta no Neon se perdeu | Projeto apagado por engano | Restaurar um arquivo de backup em um banco novo |

## 2. As duas proteções

| | Histórico do Neon | Arquivo de backup (`pg_dump`) |
|---|---|---|
| Quem faz | O próprio Neon, o tempo todo | Você, quando roda o script |
| Até quando volta | Pouco: no plano grátis, **6 horas** (limitado a 1 GB de mudanças) | Até a data do arquivo, por mais antigo que seja |
| Quanto se perde | Quase nada: dá para escolher o minuto | Tudo o que foi feito depois do backup |
| Sobrevive à perda do projeto no Neon | Não | Sim |

Os limites são os da [documentação do Neon](https://neon.com/docs/introduction/restore-window), consultada em 05/12/2026. Planos mudam: confira no painel em **Settings > Postgres > History window**.

**Quando fazer um arquivo de backup da produção:**
- **antes de todo merge que traga uma migração nova** (`V<n>__...sql`), porque o merge na `main` publica sozinho;
- uma vez por semana, se os dados importarem;
- antes de qualquer comando manual no banco.

Além do histórico, o plano grátis permite **1 snapshot manual** por projeto (uma foto do banco guardada no Neon). É útil antes de uma mudança grande.

## 3. Fazer um backup

Os scripts usam o PostgreSQL 18 instalado em `C:\Program Files\PostgreSQL\18\bin`. Rode no PowerShell, na pasta do projeto.

### Banco local

```powershell
.\scripts\backup-banco.ps1
```

### Produção (Neon)

1. No painel do Neon, abra o projeto e clique em **Connect**. Escolha a branch `production` e o banco `neondb`.
2. **Desligue "Connection pooling"**: o `pg_dump` precisa da conexão direta (o endereço não tem `-pooler`).
3. Anote o endereço (host) e o usuário. Rode, trocando os dois:

```powershell
.\scripts\backup-banco.ps1 -Servidor ENDERECO-DIRETO -Banco neondb -Usuario USUARIO
```

O `pg_dump` pede a senha na hora. Ela não vai para o comando, para o histórico do terminal nem para o repositório.

Os arquivos ficam em `C:\Users\<você>\Crona-backups`, **fora do repositório**.

> **Cuidado:** um backup da produção tem nomes, e-mails e os *hashes* das senhas. Nunca coloque no repositório, em chat ou em anexo. Guarde uma cópia em um lugar seguro fora deste computador e apague os arquivos que não servem mais.

## 4. Voltar no tempo no Neon

Use quando o estrago aconteceu **dentro da janela de histórico**.

1. Anote o **horário** em que o problema começou. Escolha um instante um pouco antes.
2. Antes de restaurar, olhe como os dados estavam nesse instante com o **Time Travel Assist** do Neon (consultas só de leitura no passado).
3. Selecione a branch `production` e abra **Backup & Restore**. Na aba **From history**, informe o horário, clique em **Next**, leia o resumo e confirme em **Restore**.
4. O endereço de conexão continua o mesmo, então não é preciso mudar nada no Render. As conexões caem por alguns segundos.
5. Confira o site (login, aprovações, calendário).

O que saber antes de confirmar:
- a restauração substitui **a branch inteira**: tudo o que foi feito depois do horário escolhido sai da `production`;
- o Neon guarda o estado anterior numa branch chamada `production_old_<horário>`. Se escolheu o horário errado, ou precisa recuperar algo feito depois, está lá. Apague quando não precisar mais.

## 5. Restaurar a partir de um arquivo

**Regra principal: nunca restaure por cima do banco em uso.** Restaure em um banco ou branch novo, confira e só então aponte a aplicação para ele.

1. Confira o arquivo na sua máquina (não toca em nenhum banco seu):

```powershell
.\scripts\ensaiar-restauracao.ps1 -Arquivo "$HOME\Crona-backups\NOME-DO-ARQUIVO.dump"
```

2. No Neon, crie um banco **vazio** novo (por exemplo `neondb_restaurado`).
3. Restaure nele, com o endereço direto. O `pg_restore` pede a senha:

```powershell
& "C:\Program Files\PostgreSQL\18\bin\pg_restore.exe" --no-owner --no-privileges --exit-on-error -d "host=ENDERECO-DIRETO dbname=neondb_restaurado user=USUARIO sslmode=require" "$HOME\Crona-backups\NOME-DO-ARQUIVO.dump"
```

4. No painel do Render, no serviço `crona-api`, troque o nome do banco dentro de `DB_URL` para o banco novo e salve. A API reinicia.
5. Se o backup for de uma versão anterior do sistema, o Flyway aplica sozinho as migrações que faltam quando a API sobe.
6. Confira o site. Só depois decida o que fazer com o banco antigo.

## 6. Ensaiar de vez em quando

Um backup que nunca foi restaurado é só uma esperança.

```powershell
.\scripts\ensaiar-restauracao.ps1
```

O script faz um backup do banco local, sobe um PostgreSQL **temporário** (porta 5499), restaura nele, compara com o original (linhas e conteúdo das tabelas, sequências, restrições e índices) e apaga o temporário. Ele só lê o banco `crona` e não precisa do superusuário `postgres`.

Se alguém estiver usando o banco local ao mesmo tempo (os testes do back-end usam), a comparação pode acusar diferença. Rode de novo com o banco parado.

**Resultado do primeiro ensaio (05/12/2026, PostgreSQL 18.1, banco local na versão 6):** restauração igual ao original, 208 itens comparados.

## 7. O que ainda não está coberto

- **O backup não é automático.** Ele depende de alguém rodar o script. Agendar exigiria guardar a senha da produção em mais um lugar.
- **O caminho no Neon ainda não foi ensaiado.** Os passos das seções 3 (produção), 4 e 5 vieram da documentação do Neon e do PostgreSQL. O ensaio feito foi só com o banco local.
- **Os segredos não estão no backup.** `JWT_SEGREDO` e os dados de conexão ficam no painel do Render. Se o segredo mudar, todos precisam fazer login de novo, sem perda de dados.
